import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { crisp } from '../../engine/detail';
import { FONT_MONO, inkTexture } from '../../engine/textures';
import { CAT_ICONS, drawIcon } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { INK, face } from './kit';
import { KEY } from './keycaps';

export interface KeyPose {
  animated: boolean;
  seat: 0 | 1;
  key: number;
  heat: number;
  travel: number;
  front: number;
  out: number;
}

/** The exhibition has no active player, buttons or personal data. A set of
 * proofs is set in the same type and at the same stations as the real keys.
 * One dynamic draw for nine prints, only mounted in the inspection mode. */
export class KeySpecimen {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly tone: THREE.BufferAttribute;
  private readonly black = new THREE.Color(INK);
  private readonly white = new THREE.Color(0.82, 0.79, 0.73);

  constructor(
    caps: ReadonlyArray<{ x: number }>, row: number, hints: readonly string[],
    actWidth: number, idX: number, idWidth: number, idY: number,
  ) {
    const page = document.createElement('canvas');
    const w = page.width = 2048, h = page.height = 1664;
    const c = page.getContext('2d', { willReadFrequently: true })!;
    // Opaque stock keeps subpixel coverage in R after readback. On a
    // transparent page the browser would unpremultiply every thin stroke.
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    const p: number[] = [], u: number[] = [], index: number[] = [];
    const stamp = (
      x: number, z: number, width: number, x0: number, y0: number, pw: number,
      print: () => void,
    ) => {
      const ph = KEY.artH;
      const base = p.length / 3;
      for (let j = 0; j < 4; j++) {
        const a = j & 1, b = j >> 1;
        p.push(x + width * (a - 0.5), z, row + KEY.d * (b - 0.5));
        u.push((x0 + a * 2 * pw) / w, 1 - (y0 + b * 2 * ph) / h);
      }
      index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      c.save();
      c.translate(x0, y0);
      c.scale(2, 2);
      c.fillStyle = '#FFF';
      c.strokeStyle = '#FFF';
      c.textBaseline = 'middle';
      print();
      c.restore();
    };

    for (let i = 0; i < 7; i++) {
      stamp(caps[i]!.x, KEY.top + 0.001, KEY.w, (i % 4) * 484 + 12,
        Math.floor(i / 4) * 552 + 10, KEY.artW, () => {
          drawIcon(c, CAT_ICONS[i]!, 18, 20, 82, '#FFF', 2);
          face(c, 785, 43, 'normal');
          c.textAlign = 'center';
          c.fillText(String(i + 1), 186, 47);
          face(c, 800, 36, 'normal', -0.02);
          c.textAlign = 'left';
          c.fillText(CAT_WORDS[i]!, 20, 164, 196);
          c.globalAlpha = 0.74;
          face(c, 650, 27, 'normal');
          c.fillText(hints[i]!, 21, 208, 192);
        });
    }
    stamp(caps[7]!.x, KEY.top + 0.001, actWidth, 1460, 562, 288, () => {
      c.textAlign = 'center';
      drawIcon(c, 'reroll', 107, 40, 74, '#FFF', 2.4);
      face(c, 800, 41, 'semi-expanded', -0.02);
      c.fillText('Cambia', 144, 143);
      face(c, 680, 27, 'normal');
      c.fillText('1 disponibile', 144, 191);
    });
    stamp(idX, idY + 0.001, idWidth, 14, 1114, 582, () => {
      c.save();
      c.translate(123, 130);
      for (let i = 0; i < 44; i++) {
        c.rotate(Math.PI / 22);
        c.beginPath();
        c.ellipse(0, -61, 13, 30, 0.13, 0, Math.PI * 2);
        c.stroke();
      }
      c.rotate(0.37);
      for (const x of [-9, 9]) c.fillRect(x - 6, -23, 12, 46);
      c.restore();
      c.font = 'bold 22px ' + FONT_MONO;
      c.letterSpacing = '3px';
      c.fillText('VERSUS  //  ARCHIVE', 239, 68, 294);
      face(c, 835, 48, 'expanded', -0.02);
      c.fillText('Caveau 07', 236, 131, 301);
      face(c, 680, 26, 'semi-expanded');
      c.globalAlpha = 0.73;
      c.fillText('7 categorie', 239, 189);
    });

    const geo = new THREE.BufferGeometry();
    this.position = new THREE.Float32BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage);
    this.tone = new THREE.Float32BufferAttribute(new Float32Array(p.length), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setIndex(index);
    geo.setAttribute('position', this.position);
    geo.setAttribute('color', this.tone);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    geo.computeVertexNormals();
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, vertexColors: true });
    m.opacityNode = crisp(texture(inkTexture(c, 'board:proofs'))).r;
    m.name = 'deck:proofs';
    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.name = 'engraved-keys';
    this.mesh.frustumCulled = false;
    this.impress(7, 0.02, 1);
    this.impress(8, 0, 1);
  }

  impress(i: number, y: number, light: number) {
    const { black: a, white: b, position, tone } = this;
    const r = a.r + (b.r - a.r) * light, g = a.g + (b.g - a.g) * light, blue = a.b + (b.b - a.b) * light;
    for (let j = 4 * i; j < 4 * i + 4; j++) {
      if (i !== 8) position.setY(j, KEY.top + 0.001 + y);
      tone.setXYZ(j, r, g, blue);
    }
    position.needsUpdate = tone.needsUpdate = true;
  }
}
