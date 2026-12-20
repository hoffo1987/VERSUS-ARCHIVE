import type { Rarity } from '../config/rarity';
import type { EntranceArchetype } from '../data/roster';
import { ARCHIVE_DIE, EDITION, REVERSE, traceInsert } from './slabDesign';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Ink = string | CanvasGradient;
const TAU = Math.PI * 2;

export function polygon(g: Context, ink: Ink, ...points: [number, number][]): void {
  g.fillStyle = ink;
  g.beginPath();
  points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.closePath();
  g.fill();
}

export function rule(g: Context, ink: Ink, width: number, x: number, y: number, x2: number, y2: number): void {
  g.strokeStyle = ink;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x2, y2);
  g.stroke();
}

export function cartouche(g: Context, rarity: Rarity, x: number, y: number, w: number, h: number, c: number): void {
  g.beginPath();
  traceInsert(g, rarity, x, y, w, h, c);
}

export function foilGradient(g: Context, rarity: Rarity, x: number, y: number, w: number, h: number): CanvasGradient {
  const gradient = g.createLinearGradient(x, y, x + w, y + h);
  const [low, mid, light] = EDITION[rarity].foil;
  const steps = rarity === 'epic' ? [low, light, mid, '#85AFFF', '#EBD2FF', mid] : [low, light, mid, low, light, mid];
  for (const [i, t] of [0, 0.24, 0.4, 0.63, 0.81, 1].entries()) gradient.addColorStop(t, steps[i]!);
  return gradient;
}

export function archiveDie(g: Context, x: number, y: number, scale: number, ink: Ink): void {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  for (const points of ARCHIVE_DIE) polygon(g, ink, ...points);
  g.restore();
}

/** Media marks survive at the size of one text capital. Each also has a different security screen. */
export function mediumStamp(g: Context, medium: string | undefined, x: number, y: number, size: number, ink: Ink): void {
  g.save();
  g.translate(x, y);
  g.scale(size / 32, size / 32);
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 3.2;
  g.lineJoin = 'round';
  if (medium === 'game') {
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      if (!i) g.moveTo(-5, -5);
      g.lineTo(-5, -15);
      g.lineTo(5, -15);
      g.lineTo(5, -5);
      g.rotate(Math.PI / 2);
    }
    g.closePath();
    g.stroke();
    g.fillRect(-2.5, -2.5, 5, 5);
  } else if (medium === 'comic') {
    g.beginPath();
    g.moveTo(-15, -12);
    g.lineTo(15, -12);
    g.lineTo(15, 7);
    g.lineTo(0, 7);
    g.lineTo(-9, 15);
    g.lineTo(-9, 7);
    g.lineTo(-15, 7);
    g.closePath();
    g.stroke();
    for (const dx of [-7, 0, 7]) g.fillRect(dx - 1.8, -4.5, 3.6, 4);
  } else if (medium === 'anime') {
    // A film cell with a four-point flash.
    g.strokeRect(-16, -12, 32, 24);
    for (const dx of [-13, 10]) for (const dy of [-8, -2, 4]) g.fillRect(dx, dy, 3, 4);
    polygon(g, ink, [0, -10], [2, -2], [9, 0], [2, 2], [0, 10], [-2, 2], [-9, 0], [-2, -2]);
  } else {
    archiveDie(g, 0, 0, 0.14, ink);
  }
  g.restore();
}

// A 32-unit punch. The same cut is used between the rules of the nameplate and
// in the inspector's small assay mark, never on a face-down anonymous print.
const PUNCH: Record<EntranceArchetype, string> = {
  slash: 'M-16 11L-8-6L3-15L-6 4Z M-6 15L5-9L16-14L2 10Z',
  impact: 'M0-16L4-6L13-12L8-3L16 0L6 4L12 13L3 8L0 16L-4 6L-13 12L-8 3L-16 0L-6-4L-12-13L-3-8Z M0-5L5 0L0 5L-5 0Z',
  glitch: 'M-14-13H10V-8H-5V-3H-14Z M-9-5H15V4H6V0H-9Z M-16 2H-5V7H10V13H-13V7H-16Z M12-13H16V-8H12Z',
  flame: 'M-4 16C-17 11-14-2-9-7Q-9-1-6 0Q1-8-3-16Q7-13 8-2L12-8Q18 9 4 16Q9 9 0 2Q1 8-4 10Q-6 12-4 16Z',
  frost: 'M-2-16H2V-10L6-14L9-11L2-5V-3L12-9L14-5L6 0L14 5L12 9L2 3V5L9 11L6 14L2 10V16H-2V10L-6 14L-9 11L-2 5V3L-12 9L-14 5L-6 0L-14-5L-12-9L-2-3V-5L-9-11L-6-14L-2-10Z',
  shadow: 'M3-15A15 15 0 1 0 15 5A13 13 0 0 1 3-15Z M8-12L10-7L15-5L10-3L8 2L6-3L1-5L6-7Z',
  cosmic: 'M0-16Q2-3 15 0Q2 3 0 16Q-2 3-15 0Q-2-3 0-16Z M9-15L11-11L15-9L11-7L9-3L7-7L3-9L7-11Z M-11 5L-7 10L-11 15L-15 10Z',
  lightning: 'M0-16H13L3-4H13L-9 16L-3 3H-14Z',
  halftone: 'M-9-14H9L16 0L9 14H-9L-16 0Z M-7-10H7L12 0L7 10H-7L-12 0Z M-4-7H2V-1H-4Z M-5 2H-1V6H-5Z M3 1H8V6H3Z',
  aura: 'M0-16L6 0L0 13L-6 0Z M-8-10Q-21 4-6 15Q-14 3-8-10Z M8-10Q21 4 6 15Q14 3 8-10Z',
  stealth: 'M-16 0Q0-21 16 0Q0 21-16 0Z M-11 0Q0-12 11 0Q0 12-11 0Z M0-6L4 0L0 6L-4 0Z',
  mech: 'M-5-16H5V-12L12-8L16-10V10L12 8L5 12V16H-5V12L-12 8L-16 10V-10L-12-8L-5-12Z M0-10L9-5V5L0 10L-9 5V-5Z M-4-4H4V4H-4Z',
};

export function punch(g: Context, kind: EntranceArchetype, x: number, y: number, size: number, ink: Ink): void {
  g.save();
  g.translate(x, y);
  g.scale(size / 32, size / 32);
  g.fillStyle = ink;
  g.fill(new Path2D(PUNCH[kind]), 'evenodd');
  g.restore();
}

export function mediumScreen(g: Context, medium: string | undefined, x: number, y: number, ink: Ink): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = g.strokeStyle = ink;
  if (medium === 'comic') {
    g.rotate(Math.PI / 6);
    g.beginPath();
    for (let j = -235; j < 235; j += 12) {
      for (let i = -235; i < 235; i += 12) {
        const r = 5 * (1 - Math.hypot(i, j) / 235);
        if (r > 0.35) {
          g.moveTo(i + r, j);
          g.arc(i, j, r, 0, TAU);
        }
      }
    }
    g.fill();
  } else if (medium === 'game') {
    // Stepped tracks with open terminals, like the lanes on a printed board.
    g.lineWidth = 2;
    g.beginPath();
    for (const sy of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const col = -i * 13, row = sy * (7 + i * 10);
        g.moveTo(160, row);
        g.lineTo(col, row);
        g.lineTo(col - 56, row + sy * 56);
        g.lineTo(col - 104, row + sy * 56);
        g.moveTo(col - 104, row + sy * 56);
        g.arc(col - 108, row + sy * 56, 4, 0, TAU);
      }
    }
    g.stroke();
  } else {
    for (let i = 0; i < 72; i++) {
      const base = i % 2 ? 88 : 54;
      polygon(g, ink, [base, 0], [255, -4], [255, 4]);
      g.rotate(TAU / 72);
    }
  }
  g.restore();
}

export function ring(g: Context, r: number, width: number, ink: Ink): void {
  g.lineWidth = width;
  g.strokeStyle = ink;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.stroke();
}

/** Four different lathe cuts. Each fits an annulus and can be re-used on the grade insert. */
export function roseEngine(g: Context, rarity: Rarity, r: number, band: number, ink: Ink): void {
  g.save();
  g.strokeStyle = g.fillStyle = ink;
  if (rarity === 'common') {
    // Railway minute track, interrupted every sixth division by a broad index.
    for (let i = 0; i < 96; i++) {
      const h = band * (i % 6 === 0 ? 1 : i % 3 === 0 ? 0.74 : 0.36);
      const w = i % 6 === 0 ? r * 0.038 : r * 0.009;
      g.fillRect(-w / 2, -r, w, h);
      g.rotate(TAU / 96);
    }
    ring(g, r - band * 0.54, r * 0.005, ink);
  } else if (rarity === 'rare') {
    // Two counter-wound banks of copper wires.
    g.lineWidth = r * 0.005;
    for (const hand of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        g.beginPath();
        for (let i = 0; i <= 576; i++) {
          const a = i * TAU / 576;
          const radius = r - band * (0.5 + 0.48 * Math.cos(a * 12 + hand * (j * 0.15 + 0.44)));
          g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
        }
        g.stroke();
      }
    }
  } else if (rarity === 'epic') {
    for (let i = 0; i < 24; i++) {
      const l = r - band;
      g.save();
      g.globalAlpha *= i % 3 === 0 ? 1 : 0.55;
      polygon(g, ink, [0, -r], [r * 0.22, -r * 0.974], [0, -l]);
      g.globalAlpha *= 0.48;
      polygon(g, ink, [r * 0.22, -r * 0.96], [l * 0.22, -l * 0.975], [r * 0.01, -l]);
      g.restore();
      g.rotate(TAU / 24);
    }
  } else {
    // Alternating long and short bicolour lancets with a folded central ridge.
    for (let i = 0; i < 48; i++) {
      const l = r - band, tip = i % 2 ? r - band * 0.28 : r;
      polygon(g, ink, [0, -tip], [0, -l], [-r * 0.044, -l - band * 0.24]);
      g.save();
      g.globalAlpha *= 0.42;
      polygon(g, ink, [0, -tip], [r * 0.044, -l - band * 0.24], [0, -l]);
      g.restore();
      g.rotate(TAU / 48);
    }
  }
  g.restore();
}

/** The reverse is built about the same spindle as the physical bezel, regardless of print resolution. */
export function reverseSeal(g: Context, rarity: Rarity, foil: Ink): void {
  const { cx, cy, outer, inner } = REVERSE;
  const { foil: [, mid, light], enamel } = EDITION[rarity];
  g.save();
  g.translate(cx, cy);
  g.save();
  // Keep the tips of the four cardinal points inside the label clearances.
  const n = rarity === 'mythic' ? 32 : rarity === 'rare' ? 16 : rarity === 'epic' ? 12 : 8;
  for (let i = 0; i < n; i++) {
    if (i === n / 2) {
      // The archive monogram signs the dial at six o'clock, outside the
      // physical bezel and above the certificate, in place of one spoke.
      g.save();
      g.rotate(Math.PI);
      archiveDie(g, 0, 278, 0.235, foil);
      for (const sx of [-1, 1]) rule(g, mid, 1.6, 37 * sx, 279, 76 * sx, 279);
      g.restore();
      g.rotate(TAU / n);
      continue;
    }
    g.save();
    g.globalAlpha = i % 2 ? 0.32 : 0.65;
    const reach = Math.min(i % 2 ? 280 : 310, 289 / Math.abs(Math.cos(i * TAU / n)));
    if (rarity === 'rare') {
      g.lineWidth = 1.6;
      g.strokeStyle = mid;
      g.beginPath();
      g.moveTo(-53, -239);
      g.bezierCurveTo(-67, -280, -12, -254, 0, -reach);
      g.bezierCurveTo(12, -254, 67, -280, 53, -239);
      g.stroke();
    } else if (rarity === 'epic') {
      polygon(g, foil, [-57, -240], [0, -reach], [27, -245]);
      g.globalAlpha *= 0.35;
      polygon(g, light, [-54, -242], [0, -reach], [-19, -245]);
    } else {
      const w = i % 4 === 0 ? 11 : 5;
      polygon(g, foil, [-w, -250], [0, -reach], [w, -250]);
      rule(g, mid, 1, w + 6, -254, w + 6, -reach + 14);
      rule(g, mid, 1, -w - 6, -254, -w - 6, -reach + 14);
    }
    g.restore();
    g.rotate(TAU / n);
  }
  g.restore();
  g.fillStyle = enamel;
  g.beginPath();
  g.arc(0, 0, outer, 0, TAU);
  g.fill();
  ring(g, outer + 6, 2, foil);
  ring(g, outer - 10, 1.5, mid);
  roseEngine(g, rarity, outer - 15, 31, foil);
  ring(g, 199, 1.5, mid);
  ring(g, inner + 6, 1.25, mid);

  // Fine concentric turning and a radial satin finish behind the struck mark.
  const satin = g.createRadialGradient(-26, -48, 5, 0, 0, inner);
  satin.addColorStop(0, mid);
  satin.addColorStop(1, enamel);
  g.save();
  g.globalAlpha = 0.22;
  g.fillStyle = satin;
  g.beginPath();
  g.arc(0, 0, inner, 0, TAU);
  g.fill();
  g.globalAlpha = 0.13;
  for (let i = 6; i < inner; i += 3.5) ring(g, i, 0.9, mid);
  g.restore();
  ring(g, inner - 9, 1.8, foil);
  for (const sy of [-1, 1]) {
    const y = sy * 123;
    polygon(g, foil, [-8, y], [0, y - 10], [8, y], [0, y + 10]);
    for (const sx of [-1, 1]) rule(g, mid, 2, 16 * sx, y, 59 * sx, y);
  }
  archiveDie(g, 0, 4, 1, '#030509');
  archiveDie(g, 0, 0, 1, foilGradient(g, rarity, -110, -80, 225, 160));
  g.restore();
}
