import * as THREE from 'three/webgpu';
import {
  abs, color, exp, float, fract, length, mix, normalWorldGeometry, positionWorld, smoothstep, step, texture, uv, vec2,
} from 'three/tsl';
import { Assembly, clipped, loft, rounded, screw } from '../ui/instruments/machining';
import { blued, brass, graphite, studio } from '../ui/instruments/finishes';
import { FONT_COND, FONT_MONO, toTexture } from './textures';
import { tableTextures } from './tableTextures';
import { DRAWER, PLAYER_COLORS, PLINTH, TABLE } from './layout';
import { detailFade, pixelFootprint, proceduralBump, TABLE_LIGHT } from './materials';
import { crisp } from './detail';

/** Widths shared by the two front serial plates, their yokes and the grip wells. */
export const FASCIA = { ribX: 7.24, gripX: 4.914, gripW: 4.228, gripY: -0.657, gripH: 0.317 } as const;

const serials = ['VA  //  07', 'N° 0007', '//  A  ·  07', '//  B  ·  07'];

/** Letterpress black, a bright lower arris and two short reference lines. The front labels
 * are cut into a deep plaque, the returns are narrow strips with just the channel identifier. */
function furnitureLabels(): THREE.MeshStandardNodeMaterial {
  const page = document.createElement('canvas');
  const w = 512, h = 224;
  page.width = w;
  page.height = h * serials.length;
  const c = page.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, page.width, page.height);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  serials.forEach((value, i) => {
    c.save();
    c.translate(w / 2, (i + 0.5) * h);
    const small = i >= 2;
    if (small) c.scale(1, 2.4);
    if (!small) {
      c.lineWidth = 3;
      c.strokeStyle = '#b40000';
      c.beginPath();
      c.roundRect(-230, -89, 460, 178, 17);
      c.stroke();
      c.fillStyle = '#d90000';
      c.fillRect(-127, -53, 254, 3.5);
      c.fillRect(-127, 49, 254, 3.5);
    }
    c.font = small ? 'bold 47px ' + FONT_MONO : '650 73px ' + FONT_COND;
    c.letterSpacing = small ? '1px' : '5px';
    c.fillStyle = '#00dc00';
    c.fillText(value, 0, 2, 328);
    c.fillStyle = '#ff0000';
    c.fillText(value, 0, -1, 328);
    c.restore();
  });
  const letters = toTexture(page, false);
  letters.name = 'case:serials';
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.79 });
  const print = crisp(texture(letters));
  const grain = crisp(texture(tableTextures().tempered, uv().mul(vec2(1.37, 3.26)))).r.sub(0.382);
  const relief = print.g.mul(0.54).add(grain.mul(4.2)).add(1).max(0.2);
  const tint = mix(color('#BE955F').mul(relief), color('#140F09'), print.r);
  m.colorNode = tint;
  m.roughnessNode = float(0.41).add(print.r.mul(0.25)).sub(grain.mul(1.63)).clamp(0.22, 0.78);
  m.normalNode = proceduralBump(grain.mul(0.002).sub(print.r.mul(0.0016)));
  m.emissiveNode = tint.mul(color('#FFDBAD')).mul(0.43).mul(TABLE_LIGHT.frontFill);
  m.name = 'case:brushed-brass';
  return studio(m, 0.73);
}

/** Perforations in the return screen. Once a cell is subpixel the openings average into a dark
 * grille, avoiding high-frequency patterns in a slow pan. A ground lip catches the room. */
function screen(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.76 });
  const p = positionWorld;
  const front = step(0.7, abs(normalWorldGeometry.z));
  const bend = p.y.mul(p.x.sign()).mul(0.52).mul(step(0, p.z));
  const q = vec2(mix(p.z, p.x.sub(bend), front), p.y);
  const f = q.mul(vec2(12, 14));
  const offset = fract(f.y.floor().mul(0.5));
  const cell = fract(vec2(f.x.add(offset), f.y)).sub(0.5);
  const r = length(cell);
  const fade = detailFade(pixelFootprint(), 15);
  const hole = mix(float(0.37), smoothstep(0.34, 0.24, r), fade);
  const lip = smoothstep(0.424, 0.33, r).mul(smoothstep(0.29, 0.36, r)).mul(fade);
  const grain = crisp(texture(tableTextures().tempered, q.mul(0.71))).r.sub(0.382);
  const steel = color('#52535A').mul(grain.mul(3.1).add(1)).mul(lip.mul(0.62).add(1));
  const plate = mix(steel, color('#07070B'), hole);
  const pool = exp(p.y.add(2.07).pow2().negate()).mul(0.64).add(0.32);
  m.colorNode = plate;
  m.aoNode = float(1).sub(hole.mul(0.91));
  m.roughnessNode = float(0.38).add(hole.mul(0.5)).sub(grain).sub(lip.mul(0.19));
  m.normalNode = proceduralBump(grain.mul(0.003).sub(hole.mul(0.007)).add(lip.mul(0.002)));
  m.emissiveNode = plate.mul(color('#FFD29D')).mul(pool).mul(TABLE_LIGHT.foot);
  m.name = 'case:perforated';
  return studio(m, 0.81);
}

/** A lamp under a louvre or a ruby / cobalt thread in a channel on the ends of the table. */
function pilotLights(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.36, metalness: 0.22 });
  const p = positionWorld;
  const side = mix(color(PLAYER_COLORS[0]), color(PLAYER_COLORS[1]), step(0, p.x));
  const trim = smoothstep(-0.49, -0.59, p.y).mul(smoothstep(-1.07, -0.96, p.y));
  const toe = smoothstep(-3.2, -3.4, p.y);
  const slit = exp(p.y.add(0.364).mul(13.2).pow2().negate()).mul(1.84).add(0.149);
  const accent = mix(color('#FFB455'), side, trim).mul(slit.add(trim.mul(0.51)).add(toe.mul(1.71)));
  m.colorNode = accent.mul(0.25);
  const pressure = TABLE_LIGHT.lock.mul(trim.mul(1.75).add(slit.mul(0.63)));
  m.emissiveNode = accent.mul(TABLE_LIGHT.frontFill).mul(pressure.add(0.95));
  m.name = 'case:pilots';
  return m;
}

export class Casework {
  readonly label = furnitureLabels();
  readonly screen = screen();
  readonly pilot = pilotLights();

  /** Real shoulder and chamfer, even on the thin side plates. UVs follow the same engraving
   * after the two pieces are turned to face opposite ways. */
  stamp(parts: Assembly, id: number, x: number, y: number, z: number, s = 0): void {
    const w = s ? 0.811 : 0.86, h = s ? 0.124 : 0.39;
    const plate = loft(rounded(w, h, s ? 0.048 : 0.031), [
      [0, -0.004], [0, 0.014], [-0.008, 0.024], [-0.016, 0.024],
    ], { segs: 3, cap: true });
    const pos = plate.getAttribute('position'), uv = plate.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / w + 0.5, 1 - (id + 0.5 - pos.getY(i) / h) / serials.length);
    }
    const turn = s * Math.PI / 2;
    parts.add(plate.rotateY(turn), this.label, x, y, z);
    for (const end of [-1, 1]) {
      const along = end * (w / 2 - 0.064);
      const bolt = screw(s ? 0.018 : 0.022, id + end, 12);
      const px = x + along * Math.cos(turn) + s * 0.024;
      const pz = z - along * Math.sin(turn) + (s ? 0 : 0.024);
      parts.add(bolt.seat.rotateY(turn), brass(), px, y, pz);
      parts.add(bolt.head.rotateY(turn), blued(), px, y, pz);
    }
  }

  /** Cast transformer cover inside the footprint of the side of the plinth. The twenty-one
   * radiator fins stand out in front of a dark cavity, a punched screen closes the return. */
  radiator(parts: Assembly, s: number): void {
    const x = s * PLINTH.w / 2, z = PLINTH.z;
    const base = TABLE.floorY + PLINTH.footH;
    // The full-length grille sits below both runners.
    const span = (DRAWER.sole - base) / (TABLE.bottomY - base);
    const y = (base + DRAWER.sole) / 2;
    const orient = (g: THREE.BufferGeometry) => g.rotateY(s * Math.PI / 2);
    const mount = (g: THREE.BufferGeometry, mat: THREE.Material, d: number, up = 0, across = 0, round = false) =>
      parts.add(orient(round ? g : g.scale(1, span, 1)), mat, x + d * s, y + up * span, z + across);
    mount(loft(rounded(3.18, 1.925, 0.038), [
      [0, -0.006, 0.14], [0, 0.047, 0.49], [-0.017, 0.068], [-0.038, 0.068], [-0.051, 0.06, 0.4],
    ], { cap: true, segs: 3 }), graphite(), 0);
    mount(loft(clipped(2.976, 1.738, 0.143, 0.017), [
      [0, 0, 0.31], [-0.017, 0.026, 1], [-0.028, 0.026], [-0.04, 0.015, 0.34],
    ], { segs: 2, brush: 'along' }), brass(), 0.061);
    mount(new THREE.PlaneGeometry(2.757, 0.558), this.screen, 0.071, 0.51);
    mount(loft(clipped(2.801, 1.016, 0.056, 0.011), [
      [0, 0, 0.22], [-0.012, 0.029, 0.96], [-0.038, 0.029, 0.9], [-0.049, 0.012, 0.09],
    ], { cap: true, segs: 2 }), graphite(), 0.065, -0.285);
    for (let j = -10; j <= 10; j++) {
      const rib = loft(clipped(0.057, 0.895, 0.014, 0.003), [
        [0, 0, 0.23], [0, 0.091, 0.79], [-0.014, 0.118, 1],
      ], { cap: true, segs: 1 });
      mount(rib, brass(), 0.075, -0.285, j * 0.129);
    }
    for (const flank of [-1, 1]) {
      for (const lift of [-1, 1]) {
        const bolt = screw(0.035, flank - lift * 0.24, 24);
        mount(bolt.seat, brass(), 0.067, lift * 0.833, flank * 1.436, true);
        mount(bolt.head, blued(), 0.067, lift * 0.833, flank * 1.436, true);
      }
    }
  }
}
