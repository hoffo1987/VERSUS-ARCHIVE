import * as THREE from 'three/webgpu';
import {
  abs, attribute, color, exp, float, fract, mix, normalWorld, positionGeometry, positionWorld,
  smoothstep, texture, uv, vec2,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CATEGORIES } from '../config/categories';
import { FONT_MONO } from './textures';
import { tableTextures } from './tableTextures';
import { crisp } from './detail';

/** The seven dividers of the specimen case. The eighth cell is blank stock, shared
 * by all the solids. Read the number from above, the category on the folded edge. */
function tabs(): THREE.CanvasTexture {
  const page = document.createElement('canvas');
  page.width = 1024;
  page.height = 192;
  const c = page.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, page.width, page.height);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const { index: i, code } of CATEGORIES) {
    c.save();
    c.translate(i * 128 + 64, 48);
    c.fillStyle = '#191919';
    c.font = '800 59px ' + FONT_MONO;
    c.fillText(String(i + 1).padStart(2, '0'), 0, -1);
    c.lineWidth = 3;
    c.strokeStyle = '#555';
    c.strokeRect(-58, -43, 116, 86);
    c.font = '800 56px ' + FONT_MONO;
    c.fillText(code, 0, 96, 110);
    c.fillRect(-51, 128, 102, 3.2);
    c.restore();
  }
  const map = new THREE.CanvasTexture(page);
  map.name = 'archive:tabs';
  map.anisotropy = 4;
  return map;
}

/** B02·10. A single additional draw, only when this case leaves its seat. The local
 * origin sits at the back of the drawer front, and +z points into the room. */
function tray(wallZ: number, level: THREE.UniformNode<'float', number>): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const ink = (g: THREE.BufferGeometry, hex: string, metal: number, tab = -1) => {
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(hex);
    const stock = new Float32Array(4 * n);
    const q = g.getAttribute('uv');
    for (let i = 0; i < n; i++) {
      c.toArray(stock, 4 * i);
      stock[4 * i + 3] = metal;
      if (tab < 0) q.setXY(i, 0.9375, 0.5);
      else q.setXY(i, (q.getX(i) + tab % 8) / 8, (q.getY(i) + (tab < 8 ? 1 : 0)) / 2);
    }
    g.setAttribute('stock', new THREE.BufferAttribute(stock, 4));
    parts.push(g);
  };
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, metal = 0.75) =>
    ink(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, metal);

  const black = '#302C2D', gold = '#C79C5D';
  block(0.82, 0.055, 1.12, 0, -0.176, -0.55, black);
  block(0.847, 0.445, 0.025, 0, -0.003, -0.007, '#4D4948');
  for (const sign of [-1, 1]) {
    const x = sign * 0.399;
    block(0.046, 0.265, 1.12, x, -0.046, -0.55, '#535356');
    block(0.049, 0.018, 1.12, x, 0.09, -0.55, gold);
    block(0.013, 0.096, 1.09, sign * 0.424, -0.071, -0.547, black);
    block(0.014, 0.016, 1.08, sign * 0.43, -0.081, -0.544, gold);
    for (let i = 0; i < 3; i++) {
      const pin = new THREE.CylinderGeometry(0.016, 0.016, 0.015, 12);
      ink(pin.rotateZ(-sign * Math.PI / 2).translate(sign * 0.423, 0.026, -0.086 - 0.31 * i), gold, 0.86);
    }
  }
  // Stagger the index by exactly one tab per file. A dark slip separates each
  // group of warm paper edges. The drawer and all its contents move as one.
  for (const { index: i } of CATEGORIES) {
    const x = (i - 3) * 0.104;
    const z = -0.083 - i * 0.107;
    const tag = i % 2 ? '#F3DAAF' : '#E5C294';
    const folder = ['#7D3530', '#504B43', '#463E37', '#614839', '#504B43', '#463E37', '#24457E'][i]!;
    // A packet has three signatures of slightly different sizes and stock.
    for (let j = 0; j < 3; j++) {
      const step = (i * 13 + j * 7) % 5;
      const stock = ['#DBCBAB', '#C1AE92', '#EBD8AC'][step % 3]!;
      block(0.701 - step * 0.004, 0.251 + step * 0.004, 0.031, (step - 2) * 0.003, -0.009, z - 0.01 - j * 0.031, stock, 0);
    }
    block(0.72, 0.292, 0.009, 0, 0, z + 0.013, folder, 0.03);
    block(0.719, 0.003, 0.009, 0, 0.146, z + 0.013, '#AA8664', 0.28);
    // Folded, open-sided stock with a narrow, burnished brass retaining strip.
    block(0.101, 0.083, 0.006, x, 0.162, z + 0.02, tag, 0.12);
    block(0.101, 0.006, 0.076, x, 0.203, z - 0.015, tag, 0.12);
    block(0.102, 0.005, 0.007, x, 0.202, z + 0.022, gold);
    block(0.101, 0.014, 0.004, x, 0.197, z - 0.052, '#775936', 0.42);
    ink(new THREE.PlaneGeometry(0.094, 0.066).rotateX(-Math.PI / 2)
      .translate(x, 0.2064, z - 0.015), tag, 0.12, i);
    ink(new THREE.PlaneGeometry(0.097, 0.05)
      .translate(x, 0.173, z + 0.0234), tag, 0.12, i + 8);
  }
  const geo = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  const mat = new THREE.MeshStandardNodeMaterial();
  mat.name = 'archive:case';
  const stock = attribute<'vec4'>('stock', 'vec4');
  const cover = smoothstep(wallZ - 0.03, wallZ + 0.42, positionWorld.z).mul(0.89).add(0.11);
  const local = positionGeometry;
  const grain = crisp(texture(tableTextures().tempered, vec2(local.x, local.z.add(local.y)))).r.sub(0.382);
  const edges = smoothstep(0.23, 0.02, abs(fract(local.z.mul(111)).sub(0.5))).mul(smoothstep(0.02, 0, stock.a));
  const print = crisp(texture(tabs(), uv())).r;
  const inside = smoothstep(0.141, 0.11, local.y).mul(smoothstep(0.38, 0.35, abs(local.x)));
  const stack = local.z.add(0.07).div(-0.107);
  const ridge = abs(fract(stack.add(0.5)).sub(0.5));
  const extra = local.x.sub(stack.round().sub(3).mul(0.104)).mul(15.6);
  const underTab = exp(extra.pow2().negate()).mul(0.67);
  const seam = exp(ridge.mul(-8)).mul(0.62);
  const shadow = float(1).sub(seam.add(underTab).mul(inside).min(0.8));
  const pigment = stock.rgb.mul(grain.mul(2.07).add(0.985).sub(edges.mul(0.39))).mul(print).mul(shadow);
  const shade = normalWorld.y.max(0).mul(0.72).add(0.52).mul(cover);
  mat.colorNode = pigment;
  mat.metalnessNode = stock.a;
  mat.roughnessNode = mix(float(0.73), float(0.22), stock.a);
  mat.aoNode = cover;
  mat.emissiveNode = pigment.mul(color('#FFDCAC')).mul(shade).mul(level);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'archive-case';
  mesh.visible = false;
  return mesh;
}

export const DRAWER_TRAVEL = 1.015;

export class ArchiveCase {
  readonly mesh: THREE.Mesh;
  private readonly rest: number[];
  private travel = 0;

  constructor(
    private readonly parts: THREE.InstancedMesh[],
    private readonly index: number,
    wallZ: number,
    back: number,
    level: THREE.UniformNode<'float', number>,
  ) {
    const origin = new THREE.Matrix4();
    parts[0]!.getMatrixAt(index, origin);
    this.rest = parts.map(p => p.instanceMatrix.array[index * 16 + 14]!);
    this.mesh = tray(wallZ, level);
    this.mesh.position.setFromMatrixPosition(origin);
    this.mesh.position.z -= back;
    this.rest.push(this.mesh.position.z);
  }

  /** Only the z translation of one instance in each bank changes. Never accumulate
   * deltas: a stop or a cut back to the menu must restore the exact original matrices. */
  set(open: number): void {
    const travel = DRAWER_TRAVEL * THREE.MathUtils.clamp(open, 0, 1);
    if (travel === this.travel) return;
    this.travel = travel;
    this.mesh.position.z = this.rest[this.parts.length]! + travel;
    this.mesh.visible = travel > 0;
    for (let i = 0; i < this.parts.length; i++) {
      const buffer = this.parts[i]!.instanceMatrix;
      buffer.array[16 * this.index + 14] = this.rest[i]! + travel;
      buffer.needsUpdate = true;
    }
  }
}
