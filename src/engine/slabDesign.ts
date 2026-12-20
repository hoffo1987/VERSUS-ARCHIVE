import type { Rarity } from '../config/rarity';

/**
 * Dies for the four editions. The same alloy is seen on the serial plate, along the
 * viewing window and on the reverse. All colour triples run shadow → body → glint.
 */
export interface SlabEdition {
  paper: [string, string, string];
  text: string;
  caption: string;
  enamel: string;
  foil: [string, string, string];
  /** Tint of the polished edge of the crystal, very little of it reaches the face. */
  edge: string;
  /** Average light returned by the label to the tabletop. */
  reflected: string;
}

export const EDITION: Record<Rarity, SlabEdition> = {
  common: {
    paper: ['#A6B4BF', '#D6DFE4', '#F6F7F1'],
    text: '#0E1B29', caption: '#283C50', enamel: '#132333',
    foil: ['#8196AE', '#C2D3E5', '#FAFDFF'], edge: '#BFDFFF', reflected: '#B9C3CB',
  },
  rare: {
    paper: ['#BA744B', '#ECC196', '#FFF0D5'],
    text: '#25100F', caption: '#542417', enamel: '#311714',
    foil: ['#B05A33', '#F2A668', '#FFE6C0'], edge: '#FFD4AB', reflected: '#C49978',
  },
  epic: {
    paper: ['#091427', '#122338', '#15515C'],
    text: '#F0FFFD', caption: '#82F5E7', enamel: '#081627',
    foil: ['#A584FE', '#51E0D2', '#D6FFFC'], edge: '#7CFFF6', reflected: '#577A89',
  },
  mythic: {
    paper: ['#08080E', '#16121C', '#392422'],
    text: '#FFE7A1', caption: '#F5C568', enamel: '#120D16',
    foil: ['#B87A24', '#F1BD50', '#FFF2BC'], edge: '#FFE193', reflected: '#967340',
  },
};

/** Coordinates shared by the engraved plate and the metalwork laid over it, in printer units. */
export const NAMEPLATE = {
  w: 1024, h: 300, dialX: 880, dialY: 119, dialRadius: 88,
  paper: [13, 13, 738, 274, 30],
  grade: [756, 16, 248, 268, 31],
  tab: [767, 216, 226, 53, 12],
} as const;
export const REVERSE = {
  w: 768, h: 1280, cx: 384, cy: 474,
  outer: 249, inner: 169,
} as const;

/** The two slashes from the archive wordmark become the ascending strokes of a split V. */
export const ARCHIVE_DIE: [number, number][][] = [
  [[-119, -72], [-66, -72], [-14, 22], [-39, 68]],
  [[-29, 86], [56, -72], [85, -72], [0, 86]],
  [[15, 86], [100, -72], [122, -72], [37, 86]],
  [[-35, -72], [28, -72], [-3, -13]],
];

export const STAT_STRIP = { w: 1024, h: 120, pad: 23 } as const;
/** Shear of the brushing as it passes over the side of the case. */
export const BRUSH_SHEAR = 0.65;

export function statCell(count: number) {
  return (STAT_STRIP.w - 2 * STAT_STRIP.pad) / count;
}

interface InsertPath {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void;
  closePath(): void;
}

/** The same die cuts the actual bevels in 3D and traces the artwork onto the stock. */
export function traceInsert(g: InsertPath, rarity: Rarity, x: number, y: number, w: number, h: number, c: number): void {
  if (rarity === 'common') c *= 0.6;
  g.moveTo(x + c, y);
  const corner = (ox: number, oy: number, ax: number, ay: number, bx: number, by: number) => {
    const point = (a: number, b: number) => g.lineTo(ox + ax * a + bx * b, oy + ay * a + by * b);
    point(c, 0);
    if (rarity === 'common') {
      g.bezierCurveTo(ox + ax * c * 0.448, oy + ay * c * 0.448,
        ox + bx * c * 0.448, oy + by * c * 0.448, ox + bx * c, oy + by * c);
    } else if (rarity === 'rare') {
      // Concave quarter-circle on the bronze ticket.
      g.bezierCurveTo(ox + ax * c + bx * c * 0.552, oy + ay * c + by * c * 0.552,
        ox + ax * c * 0.552 + bx * c, oy + ay * c * 0.552 + by * c, ox + bx * c, oy + by * c);
    } else {
      if (rarity === 'mythic') {
        point(c, c * 0.32);
        point(c * 0.56, c * 0.32);
        point(c * 0.32, c * 0.56);
        point(c * 0.32, c);
      }
      point(0, c);
    }
  };
  corner(x + w, y, -1, 0, 0, 1);
  corner(x + w, y + h, 0, -1, -1, 0);
  corner(x, y + h, 1, 0, 0, -1);
  corner(x, y, 0, 1, 1, 0);
  g.closePath();
}
