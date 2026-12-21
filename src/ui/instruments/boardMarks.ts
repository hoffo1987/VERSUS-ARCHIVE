import * as THREE from 'three/webgpu';
import { color, float, mix, texture } from 'three/tsl';
import { crisp } from '../../engine/detail';
import { BOARD } from '../../engine/layout';
import { FONT_COND, FONT_MONO, inkTexture } from '../../engine/textures';
import { graphite } from './finishes';
import type { Assembly } from './machining';

type RGB = THREE.Node<'vec3'>;

/** Fourteen pitches between the countersunk bolts, indexed from the same
 * centres as the glass cells. Below this strip on the die is the back seal.
 * No typography is rasterized during a number or turn change. */
export function mountScales(parts: Assembly) {
  const page = document.createElement('canvas');
  const w = page.width = 4096, h = page.height = 256;
  const c = page.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#FFF';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.translate(w / 2, 16);

  const pitch = (1720 + 12) / 14 * 16.1 / 16;
  c.font = 'bold 15px ' + FONT_MONO;
  for (let j = -7; j <= 7; j++) {
    const x = Math.round(j * pitch);
    c.fillRect(x - 1, -8, 2, 16);
    if (j === 7) break;
    for (let k = 1; k < 10; k++) {
      if (k === 5 || k === 4 || k === 6) continue;
      c.fillRect(Math.floor(x + pitch * k * 0.1), k === 3 || k === 7 ? -1 : 3, 1, k === 3 || k === 7 ? 9 : 5);
    }
    c.fillText(String(j + 8).padStart(2, '0'), x + pitch / 2, 1);
  }
  c.font = 'bold 18px ' + FONT_MONO;
  c.letterSpacing = '1px';
  c.fillText('//  VERSUS ARCHIVE', -1767, 1, 352);
  c.fillText('CAVEAU  07  //', 1767, 1, 362);
  for (const sign of [-1, 1]) {
    const x = 993 * sign;
    c.fillRect(x, 6, 482 * sign, 1);
    for (let j = 0; j <= 60; j++) {
      const dh = j % 10 === 0 ? 14 : j % 5 === 0 ? 9 : 5;
      c.fillRect(x + 8 * j * sign, 6 - dh, dh === 14 ? 2 : 1, dh);
    }
  }

  c.translate(0, 124);
  c.font = '710 88px ' + FONT_COND;
  c.letterSpacing = '6px';
  c.fillText('VERSUS  //  ARCHIVE', 0, -20, 842);
  c.font = 'bold 24px ' + FONT_MONO;
  c.letterSpacing = '4px';
  c.fillText('SERIE  07    ·    UNITÀ  SEGNAPUNTI', 0, 47, 785);
  for (const s of [-1, 1]) {
    c.fillRect(-451, 82 * s, 902, 2);
    for (let i = 0; i < 7; i++) c.fillRect((392 + i * 10) * s, 36, 4, 17);
  }

  const die = inkTexture(c, 'board:seal-and-scale');
  const mark = crisp(texture(die)).r;
  const m = graphite.fresh();
  m.name = 'board:gilt';
  m.colorNode = mix(m.colorNode as RGB, color('#E4BB73'), mark);
  m.emissiveNode = color('#FFCD87').mul(mark.mul(0.94));
  m.roughnessNode = mix(m.roughnessNode as THREE.Node<'float'>, float(0.28), mark);
  const plate = (width: number, height: number, line: number) => {
    const g = new THREE.PlaneGeometry(width, height);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * width / 16,
      1 - (line + (0.5 - uv.getY(i)) * height * 256) / h);
    return g;
  };
  parts.add(plate(16, 0.078125, 16), m, 0, BOARD.middle + 0.835, 0.001);
  parts.add(plate(3.88, 0.78, 140).rotateY(Math.PI), m, 0, BOARD.middle, -0.409);
}
