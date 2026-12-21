import * as THREE from 'three/webgpu';
import { boundDraw } from './drawBounds';
import {
  abs, attribute, color, exp, float, fract, length, max, mix, normalWorld,
  positionGeometry, smoothstep, texture, uv, vec2,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FONT_COND } from './textures';
import { TABLE } from './layout';
import { VAULT } from './vault';
import { crisp } from './detail';
import { detailFade, pixelFootprint, proceduralBump, TABLE_LIGHT } from './materials';
import { tableTextures } from './tableTextures';

const BAYS = VAULT.bayCount;
const STEEL = '#41424A', SHADOW = '#1A1D22', BRASS = '#AB8350', RUB = '#D2AD72';
const HEAD = 9.54;
const FOOT = 1.17;

/** Left wall 01–07, right wall 08–14. One inset plate above each return. */
function signs(): THREE.CanvasTexture {
  const page = document.createElement('canvas');
  const w = 624, h = 156;
  page.width = w;
  page.height = h * 2 * BAYS;
  const c = page.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, page.width, page.height);
  c.font = '540 99px ' + FONT_COND;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (let i = 0; i < BAYS * 2; i++) {
    c.save();
    c.translate(0, (i + 0.5) * h);
    const id = String(i + 1).padStart(2, '0');
    // A blackened groove with a bright stroke at the base of each form.
    c.fillStyle = '#00da00';
    c.fillText(id, w - 39, 9);
    c.fillStyle = '#ff0000';
    c.fillText(id, w - 42, 4);
    c.fillStyle = '#0000d2';
    c.fillRect(0, -h / 2, 119, h);
    c.fillRect(121, -h / 2, 2, h);
    c.transform(1, 0, -0.36, 1, 0, 0);
    for (const x of [40, 66]) {
      c.fillStyle = '#00db00';
      c.fillRect(x + 4, -26, 13, 61);
      c.fillStyle = '#ff0000';
      c.fillRect(x, -31, 13, 61);
    }
    c.restore();
  }
  const t = new THREE.CanvasTexture(page);
  t.anisotropy = 8;
  t.name = 'vault:aisles';
  return t;
}

/** The vertical slots carry the warm top light down a bank of graphite and bronze baffles.
 * Each wing has its own thin bounding box. From either playing position both draws drop out. */
export function sideBays(level: THREE.UniformNode<'float', number>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'side-bays';
  group.matrixAutoUpdate = false;
  const p = positionGeometry;
  const w = VAULT.sidePitch;
  const x = p.x.sub(p.x.div(w).round().mul(w));
  const polished = attribute<'vec3'>('alloy', 'vec3');
  const finish = attribute<'vec3'>('finish', 'vec3');
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0.81 });
  mat.name = 'vault:returns';
  const grain = crisp(texture(tableTextures().tempered, p.xy.mul(0.65))).r.sub(0.382);
  const label = smoothstep(0.01, 0.99, finish.z);
  const address = vec2(uv().x, float(1).sub(finish.z.sub(uv().y).div(BAYS * 2)));
  const relief = crisp(texture(signs(), address)).rgb.mul(label);
  const metal = mix(polished, color('#D9AF70'), relief.r);
  const ink = metal.mul(float(1).sub(relief.g.mul(0.97)).sub(relief.b.mul(0.63)));
  const pores = length(fract(p.xy.mul(18.5)).sub(0.5));
  const fine = detailFade(pixelFootprint(), 18.5);
  const mesh = mix(float(0.427), smoothstep(0.369, 0.234, pores), fine).mul(finish.y);
  const base = ink.mul(grain.mul(3.21).add(0.96).max(0.18)).mul(float(1).sub(mesh.mul(0.88)));
  const down = max(float(HEAD).sub(p.y), 0);
  const fall = exp(down.mul(-0.78)).mul(smoothstep(HEAD + 0.08, HEAD - 0.01, p.y));
  const radius = down.mul(0.18).add(0.94);
  const cove = exp(x.div(radius).pow2().negate()).mul(fall);
  const gleam = exp(p.y.sub(FOOT).mul(-2.87).min(0)).mul(exp(x.mul(0.95).pow2().negate()));
  const nameplate = exp(p.y.sub(HEAD + 0.11).abs().mul(-1.72)).mul(label);
  const lip = normalWorld.y.max(0).mul(1.31).add(abs(normalWorld.z).mul(0.56)).add(0.79);
  const source = cove.mul(3.83).add(gleam.mul(0.47)).add(nameplate.mul(1.32));
  const pressure = TABLE_LIGHT.lock.mul(1.11).add(1);
  const wall = color('#FFC987').mul(source.mul(lip).add(finish.x).mul(pressure)).add(color('#ABCAFF').mul(0.15));
  mat.colorNode = base;
  mat.emissiveNode = base.mul(wall).mul(level);
  mat.roughnessNode = float(0.42).sub(grain).add(mesh.mul(0.36)).clamp(0.21, 0.91);
  mat.normalNode = proceduralBump(grain.mul(0.005).sub(mesh.mul(0.007)).add(relief.r.mul(0.014)));

  for (const side of [-1, 1]) {
    const pieces: THREE.BufferGeometry[] = [];
    // In the local frame +z points into the room, x runs left to right across the inscriptions.
    const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, hex: string, light: number, holes = 0, id = 0) => {
      const n = g.getAttribute('position').count;
      const colour = new THREE.Color(hex);
      const alloy = new Float32Array(3 * n);
      const finish = new Float32Array(3 * n);
      for (let i = 0; i < n; i++) {
        colour.toArray(alloy, i * 3);
        finish[3 * i] = light;
        finish[3 * i + 1] = holes;
        finish[3 * i + 2] = id;
      }
      g.setAttribute('alloy', new THREE.BufferAttribute(alloy, 3));
      g.setAttribute('finish', new THREE.BufferAttribute(finish, 3));
      pieces.push(g.translate(x, y, z));
    };
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, light: number, holes = 0) =>
      add(new THREE.BoxGeometry(w, h, d), x, y, z, hex, light, holes);
    box(BAYS * w, 0.215, 0.76, 0, 0.1075, 0.38, SHADOW, 0.29);
    box(BAYS * w, 0.021, 0.056, 0, 0.203, 0.74, BRASS, 0.23);
    for (let b = 0; b < BAYS; b++) {
      const at = side * w * (b - (BAYS - 1) / 2);
      const mid = (HEAD + FOOT) / 2;
      const h = HEAD - FOOT;
      // Acoustic lining and the baffle field. A rising diagonal of bright tips picks
      // up the line of the two slashes on the address plate.
      box(4.23, 10.51, 0.417, at, 5.465, 0.209, SHADOW, 0.11);
      box(3.9, h, 0.026, at, mid, 0.429, STEEL, 0.19, 1);
      for (let n = -7; n <= 7; n++) {
        const xx = at + 0.25 * n;
        const tip = 2.25 + (b % 2 ? -1 : 1) * n * 0.174;
        box(0.083, h, 0.307, xx, mid, 0.576, STEEL, 0.18);
        box(0.047, h, 0.037, xx, mid, 0.732, '#695440', 0.19);
        box(0.014, h, 0.028, xx - 0.014, mid, 0.747, RUB, 0.084);
        box(0.092, tip, 0.263, xx - 0.029, HEAD - tip / 2, 0.581, '#7C6347', 0.25);
        box(0.032, tip, 0.026, xx - 0.057, HEAD - tip / 2, 0.713, BRASS, 0.18);
      }
      for (const edge of [-1, 1]) {
        box(0.198, 10.62, 0.783, at + edge * 2.055, 5.523, 0.395, SHADOW, 0.29);
        box(0.034, 9.42, 0.14, at + edge * 1.948, 5.81, 0.653, BRASS, 0.41);
      }
      // Label and the lipped housing of the downlight.
      box(3.97, 0.907, 0.308, at, 10.144, 0.552, '#594B3C', 0.41);
      add(new THREE.PlaneGeometry(3.863, 0.87), at, 10.15, 0.708, '#8D724F', 0.41, 0, b + (side < 0 ? 1 : BAYS + 1));
      for (const y of [9.58, 10.71]) {
        box(4.053, 0.176, 0.808, at, y, 0.415, SHADOW, 0.27);
        box(3.941, 0.034, 0.059, at, y + (y < 10 ? 0.081 : -0.083), 0.739, BRASS, 0.88);
      }
      box(2.42, 0.041, 0.206, at, HEAD - 0.065, 0.607, '#FFD399', 3.86);
      // Horizontal metal louvres on a raised plinth with two button-head fasteners.
      box(4.057, 0.935, 0.289, at, 0.681, 0.545, STEEL, 0.31);
      box(3.151, 0.652, 0.031, at, 0.68, 0.691, SHADOW, 0.2, 1);
      for (let i = -2; i <= 2; i++) {
        box(3.116, 0.033, 0.103, at, 0.68 + i * 0.139, 0.733, BRASS, 0.19);
      }
      for (const sign of [-1, 1]) {
        box(0.042, 0.675, 0.064, at + sign * 1.573, 0.685, 0.724, BRASS, 0.37);
        const x = at + sign * 1.78;
        add(new THREE.CylinderGeometry(0.068, 0.085, 0.038, 12).rotateX(Math.PI / 2), x, 0.68, 0.707, BRASS, 0.54);
        add(new THREE.CircleGeometry(0.045, 6), x, 0.68, 0.73, SHADOW, 0.14);
      }
      box(4.067, 0.093, 0.29, at, FOOT - 0.033, 0.624, SHADOW, 0.4);
      box(3.908, 0.026, 0.051, at, FOOT + 0.016, 0.742, BRASS, 0.53);
      // Canister above the low dado, set back between pairs of bays.
      box(0.62, 0.117, 0.73, at + side * w / 2, 1.152, 0.38, STEEL, 0.26);
      box(0.471, 0.036, 0.26, at + side * w / 2, 1.224, 0.516, '#FFD6A0', 2.5);
    }
    const geometry = mergeGeometries(pieces, false)!;
    for (const g of pieces) g.dispose();
    const wall = new THREE.Mesh(geometry, mat);
    wall.name = side < 0 ? 'return-west' : 'return-east';
    wall.position.set(side * VAULT.sideX, TABLE.floorY, VAULT.back + w * BAYS / 2);
    wall.rotation.y = -side * Math.PI / 2;
    wall.updateMatrix();
    wall.matrixAutoUpdate = false;
    boundDraw(wall);
    group.add(wall);
  }
  return group;
}
