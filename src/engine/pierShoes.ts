import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, color, cos, exp, float, fract, length, max, mix, normalWorld,
  positionGeometry, positionWorld, reflect, smoothstep, step, texture, vec2,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clipped, disc, lieDown, loft, rounded, screw, type Section } from '../ui/instruments/machining';
import { studio } from '../ui/instruments/finishes';
import { castingPart } from './casting';
import { crisp } from './detail';
import { boundDraw, instanceBoxes } from './drawBounds';
import { TABLE } from './layout';
import { detailFade, pixelFootprint, proceduralBump, TABLE_LIGHT } from './materials';
import { tableTextures } from './tableTextures';
import { FONT_MONO } from './textures';
import { VAULT } from './vault';

type Level = THREE.UniformNode<'float', number>;
const lampZ = VAULT.pierLightZ - VAULT.pierZ;
const iron = '#393638', bronze = '#986C41', rim = '#C79A62', rubber = '#12151C';
const tag = { y: 0.288, w: 0.393, h: 0.202 };

/** A and B follow the numbering of the two banks of files, from the vault out. */
function addresses(): THREE.CanvasTexture {
  const page = document.createElement('canvas');
  page.width = 288;
  page.height = 144 * 6;
  const c = page.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, page.width, page.height);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '590 77px ' + FONT_MONO;
  c.fillStyle = '#fff';
  for (let i = 0; i < 6; i++) c.fillText((i < 3 ? 'A' : 'B') + ' 0' + (i % 3 + 1), 144, i * 144 + 74);
  const map = new THREE.CanvasTexture(page);
  map.anisotropy = 4;
  map.name = 'pier:addresses';
  return map;
}

/** One turning around the concrete and a separate, flush glass in the floor.
 * Omit the buried faces of the steps. A negative flag marks the glass (-1)
 * or the stamped face of the tab (-2). The unlit side columns have no lamp. */
function shoe(lit: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const face = (g: THREE.BufferGeometry, hex: string, light: number, x: number, y: number, z: number) =>
    parts.push(castingPart(g, hex, light).translate(x, y, z));
  const ring = (w: number, section: Section, hex: string, light: number, cap = false) =>
    face(lieDown(loft(clipped(w, w, 0.085), section, { segs: 1, cap })), hex, light, 0, 0, 0);
  ring(2 * VAULT.shoeHalf, [[-0.017, -0.003, 0.18], [-0.017, 0.029, 0.3], [0, 0.044, 0.86],
    [0, 0.104], [-0.017, 0.127], [-0.073, 0.127, 0.42]], iron, 0.46);
  ring(1.914, [[0, 0.125], [-0.006, 0.136], [-0.057, 0.136, 0.62], [-0.069, 0.123]], rim, 0.79);
  ring(1.8, [[-0.007, 0.121, 0.23], [-0.007, 0.153, 0.5], [0, 0.167, 0.92],
    [0, 0.41], [-0.015, 0.425, 0.49]], iron, 0.65);
  ring(1.841, [[-0.033, 0.396, 0.38], [0, 0.438, 0.89], [0, 0.46], [-0.025, 0.478],
    [-0.075, 0.478, 0.51]], bronze, 0.88);
  ring(1.862, [[-0.014, 0.439], [0, 0.446], [0, 0.462], [-0.021, 0.475]], rim, 0.93);
  ring(1.739, [[0, 0.47, 0.32], [0, 0.498, 0.62], [-0.018, 0.512], [-0.039, 0.512, 0.47],
    [-0.039, 0.539, 0.44], [-0.019, 0.556], [-0.019, 0.592], [-0.031, 0.612, 0.64]], iron, 0.68);
  ring(1.712, [[-0.029, 0.601, 0.49], [0, 0.617], [0, 0.631], [-0.016, 0.644],
    [-0.058, 0.644, 0.47]], rim, 0.94, true);
  const blank = rounded(tag.w, tag.h, 0.014);
  face(loft(blank, [[0.025, 0.894, 0.13], [0.021, 0.911], [0, 0.914, 0.45]], { segs: 2, cap: true }),
    rubber, 0.31, 0, tag.y, 0);
  face(loft(blank, [[0, 0.91, 0.45], [0, 0.926], [-0.009, 0.935]], { segs: 2, cap: true }),
    rim, -2, 0, tag.y, 0);
  for (const s of [-1, 1]) {
    const bolt = screw(0.061, s * 0.367, 24);
    face(bolt.seat, bronze, 0.98, s * 0.465, tag.y, 0.899);
    face(bolt.head, rim, 0.89, s * 0.465, tag.y, 0.899);
  }
  if (lit) {
    const plan = clipped(0.882, 0.505, 0.061);
    const top = 0.037;
    const plate = (s: Section, hex: string, k: number, cap = false) =>
      face(lieDown(loft(plan, s, { cap, segs: 1 })), hex, k, 0, 0, lampZ);
    plate([[0, -0.004, 0.24], [0, 0.012, 0.64], [-0.032, top], [-0.058, top, 0.74],
      [-0.067, 0.031, 0.36], [-0.082, 0.031, 0.39], [-0.09, top]], iron, 0.81, true);
    plate([[-0.066, 0.031], [-0.069, 0.039], [-0.079, 0.039], [-0.082, 0.031]], rim, 0.96);
    for (const s of [-1, 1]) {
      const pin = screw(0.032, s * 0.43, 12);
      face(lieDown(pin.seat), bronze, 1.04, s * 0.266, top, lampZ);
      face(lieDown(pin.head), '#272531', 0.62, s * 0.266, top, lampZ);
    }
    const lens = (s: Section, hex: string, gain: number, cap = false) =>
      face(lieDown(loft(disc(0.137), s, { segs: 6, cap })), hex, gain, 0, 0, lampZ);
    lens([[0.043, 0.036, 0.13], [0.034, 0.045], [0.017, 0.045, 0.31], [-0.016, 0.042]], rubber, 0.62);
    lens([[0.027, 0.043], [0.021, 0.055], [0.011, 0.055], [0, 0.044], [-0.009, 0.044, 0.32]], rim, 1.06);
    lens([[-0.008, 0.041], [-0.015, 0.048], [-0.039, 0.053]], '#9F7652', -1, true);
  }
  const g = mergeGeometries(parts, false)!;
  for (const piece of parts) piece.dispose();
  return g;
}

export function pierShoes(level: Level, lamp: Level): THREE.Group {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0.81 });
  mat.name = 'pier:machined-bronze';
  const p = positionGeometry, n = normalWorld;
  const stock = attribute<'vec4'>('stock', 'vec4');
  const label = step(stock.w, -1.5);
  const lens = step(stock.w, -0.5).sub(label);
  const eye = cameraPosition.sub(positionWorld).normalize();
  const ray = reflect(eye.negate(), n);
  const lit = step(positionWorld.z, -6);
  const ordinal = step(12, abs(positionWorld.x)).add(lit.oneMinus()).add(step(0, positionWorld.x).mul(3));
  const digits = vec2(p.x.div(tag.w).add(0.5).clamp(0, 1),
    ordinal.add(p.y.sub(tag.y).div(tag.h).add(0.5).clamp(0, 1).oneMinus()).div(6).oneMinus());
  const ink = crisp(texture(addresses(), digits)).r.mul(label);
  const footPrint = pixelFootprint();
  // Turn the same flute around the three free sides. The front stops short
  // of the two screws. Fade the milling when it becomes finer than a pixel.
  const side = step(abs(p.x), abs(p.z));
  const u = mix(p.z, p.x, side);
  const band = smoothstep(0.178, 0.199, p.y).mul(smoothstep(0.401, 0.376, p.y));
  const slits = smoothstep(0.79, 0.77, abs(u)).mul(band).mul(detailFade(footPrint, 15))
    .mul(max(smoothstep(0.59, 0.604, abs(u)), step(p.z, 0.86)));
  const groove = smoothstep(0.246, 0.129, abs(fract(u.mul(15).add(0.5)).sub(0.5))).mul(slits);
  const grain = crisp(texture(tableTextures().tempered,
    vec2(p.x.add(p.z.mul(0.73)), p.y.mul(1.43).add(p.z.mul(0.93))))).r.sub(0.382);
  const tint = stock.xyz.mul(grain.mul(3.1).add(1).clamp(0.55, 1.46))
    .mul(groove.mul(-0.88).add(1)).mul(ink.mul(-0.942).add(1));
  // Local bounce from the lamp below the tab and a streak on the rolled lips.
  const centre = exp(p.x.div(p.y.mul(0.41).add(0.28)).pow2().negate()).mul(smoothstep(0.3, 0.9, p.z));
  const wash = centre.mul(lit).mul(TABLE_LIGHT.lock.mul(0.43).add(1));
  const bevel = smoothstep(0.02, 0.54, n.y).mul(smoothstep(0.99, 0.81, n.y));
  const glint = exp(ray.x.add(0.15).mul(4.5).pow2().negate()).mul(0.83)
    .add(exp(ray.z.sub(0.24).mul(4.2).pow2().negate()).mul(0.41));
  const warm = color('#FFDFBA').mul(stock.w.max(0).add(label).mul(0.39)
    .add(wash.mul(0.86)).add(glint.mul(bevel.mul(2.84).add(0.053))));
  const fill = warm.mul(level).mul(lit.mul(0.71).add(0.29));
  const r = length(vec2(p.x, p.z.sub(lampZ)));
  const fresnel = cos(r.mul(2 * Math.PI * 50).add(eye.y.mul(3.7))).mul(detailFade(footPrint, 50));
  const core = smoothstep(0.121, 0.043, r).mul(fresnel.mul(0.43).add(1));
  const beam = mix(color('#F7A159'), color('#FFE5B9'), core.clamp(0, 1))
    .mul(core.mul(1.32).add(0.084)).mul(lens).mul(lamp).mul(TABLE_LIGHT.lock.mul(0.49).add(1));
  mat.colorNode = tint;
  mat.roughnessNode = float(0.391).add(groove.mul(0.19)).sub(grain.mul(1.04)).sub(bevel.mul(0.12)).clamp(0.215, 0.74);
  mat.normalNode = proceduralBump(grain.mul(0.0024).sub(groove.mul(0.0065)).sub(ink.mul(0.0016))
    .add(fresnel.mul(lens).mul(0.0011)));
  mat.emissiveNode = tint.mul(fill).add(beam);

  const group = new THREE.Group();
  group.name = 'pier-shoes';
  const finish = studio(mat, 0.63);
  const matrix = new THREE.Matrix4();
  const base = (g: THREE.BufferGeometry, xs: readonly number[], rear: boolean) => {
    const m = new THREE.InstancedMesh(g, finish, 2 * xs.length);
    m.matrixAutoUpdate = false;
    m.name = rear ? 'pier:rear' : 'pier:side';
    let j = 0;
    for (const x of xs) for (const s of [-1, 1]) {
      matrix.makeRotationY(rear ? 0 : -s * Math.PI / 2);
      m.setMatrixAt(j++, matrix.setPosition(s * x, TABLE.floorY, rear ? VAULT.pierZ : VAULT.sidePierZ));
    }
    boundDraw(m, instanceBoxes(m));
    group.add(m);
  };
  base(shoe(true), VAULT.pierX, true);
  base(shoe(false), [VAULT.sidePierX], false);
  return group;
}
