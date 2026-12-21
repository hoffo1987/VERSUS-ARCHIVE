import * as THREE from 'three/webgpu';
import { castingPart } from './casting';
import {
  abs, attribute, cameraPosition, color, cos, exp, float, fract, length, max, mix, normalWorld,
  positionGeometry, positionWorld, reflect, smoothstep, step, texture, vec2,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lieDown, loft, pierced, rounded, screw, type Outline, type Section } from '../ui/instruments/machining';
import { studio } from '../ui/instruments/finishes';
import { TABLE } from './layout';
import { VAULT } from './vault';
import { boundDraw, instanceBoxes } from './drawBounds';
import { crisp } from './detail';
import { detailFade, pixelFootprint, proceduralBump, TABLE_LIGHT } from './materials';
import { tableTextures } from './tableTextures';
import { FONT_MONO } from './textures';

const top = 0.073;
const fastener = { x: 0.337, z: 0.95 };
const pitch = 0.19;

function serials(): THREE.CanvasTexture {
  const page = document.createElement('canvas');
  page.width = 516;
  page.height = 140 * 6;
  const c = page.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, page.width, page.height);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '590 66px ' + FONT_MONO;
  c.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    c.save();
    c.translate(page.width / 2, (i + 0.5) * 140);
    c.fillStyle = c.strokeStyle = '#fff';
    c.beginPath();
    c.roundRect(-181, -48, 265, 96, 21);
    c.stroke();
    c.fillText((i < 3 ? 'O' : 'E') + ' 0' + (i % 3 + 1), -48, 2);
    c.transform(1, 0, -0.39, 1, 0, 0);
    for (const x of [133, 165]) c.fillRect(x, -28, 12, 56);
    c.restore();
  }
  const map = new THREE.CanvasTexture(page);
  map.anisotropy = 8;
  map.name = 'aisle:serial';
  return map;
}

/** One casting for all six fittings. Keep the recess shallow enough that the
 * edge of the glass is visible when looking down the aisle at floor level. */
function casting(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bronze = '#816743', bevel = '#C79A5F', gunmetal = '#383536';
  const fit = (g: THREE.BufferGeometry, hex: string, light: number, x = 0, y = 0, z = 0) => {
    parts.push(lieDown(castingPart(g, hex, light)).translate(x, y, z));
  };
  const trim = (o: Outline, s: Section, hex: string, light: number, cap = false) =>
    fit(loft(o, s, { segs: 5, brush: 'along', cap }), hex, light);
  const border = rounded(VAULT.grateW, VAULT.grateD, 0.131);
  const lip = 0.082;
  const pane = { x: 0, y: 0, w: 0.62, h: 1.737, r: 0.022 };
  const inside = rounded(pane.w, pane.h, pane.r);
  trim(border, [[0, -0.004], [0, 0.007], [-0.008, 0.014], [-0.028, 0.014, 0.21]], '#191A1E', 0.24, true);
  trim(border, [
    [-0.017, 0.011, 0.29], [-0.017, 0.022, 0.73], [-0.051, 0.065], [-0.061, top],
    [-0.065, top, 0.72], [-0.068, top - 0.004, 0.28], [-0.079, top - 0.004, 0.33], [-lip, top],
  ], gunmetal, 0.58);
  trim(border, [[-0.069, top - 0.004], [-0.07, top + 0.001], [-0.076, top + 0.001], [-0.077, top - 0.004]], bevel, 0.85);
  fit(pierced(rounded(VAULT.grateW - 2 * lip, VAULT.grateD - 2 * lip, 0.131 - lip), [pane]), gunmetal, 0.64, 0, top);
  trim(inside, [
    [0.009, top, 0.46], [0.006, top + 0.003], [0.001, top + 0.003], [0, top, 0.68],
    [0, 0.043, 0.3], [-0.009, 0.036, 0.11],
  ], bronze, 0.57);
  // A negative fourth component marks the prismatic glass.
  fit(new THREE.PlaneGeometry(pane.w, pane.h), '#30281F', -1, 0, 0.049);
  // A folded edge catches the light on either side of the crown. The ends
  // are buried in the two jambs, so extrude this profile without end faces.
  const rail = [
    [-0.019, 0.041, 0.13], [-0.019, 0.068, 0.58], [-0.015, top, 1],
    [0.015, top, 1], [0.019, 0.068, 0.58], [0.019, 0.041, 0.13],
  ] as const;
  const pos = [], shade = [], idx = [];
  for (let i = 1; i < rail.length; i++) {
    const start = pos.length / 3;
    for (const [at, height, ao] of [rail[i - 1]!, rail[i]!]) {
      pos.push(-0.312, -at, height, 0.312, -at, height);
      shade.push(ao, ao);
    }
    idx.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
  }
  const slat = new THREE.BufferGeometry().setIndex(idx);
  slat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  slat.setAttribute('ao', new THREE.Float32BufferAttribute(shade, 1));
  slat.computeVertexNormals();
  for (let i = -4; i <= 4; i++) fit(slat.clone(), bronze, 0.42, 0, 0, pitch * i);
  slat.dispose();
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const x = side * fastener.x, z = end * fastener.z;
    const bolt = screw(0.034, side + end * 0.52, 24);
    fit(bolt.seat, bevel, 0.81, x, top, z);
    fit(bolt.head, '#293039', 0.41, x, top, z);
  }
  const g = mergeGeometries(parts, false)!;
  for (const part of parts) part.dispose();
  g.computeBoundingBox();
  return g;
}

/** A smoked refractor below a bronze comb. Its strips of light follow the
 * view through the ribs and are shadowed by the nine actual crosspieces. */
export function aisleLamps(level: THREE.UniformNode<'float', number>): THREE.Group {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.83 });
  m.name = 'aisle:bronze';
  const p = positionGeometry, q = abs(p.xz);
  const a = attribute<'vec4'>('stock', 'vec4');
  const glass = step(a.w, -0.5);
  const footprint = pixelFootprint();
  const grain = crisp(texture(tableTextures().tempered, p.xz.mul(vec2(1.7, 3.9)))).r.sub(0.382);
  const screwDistance = length(q.sub(vec2(fastener.x, fastener.z)));
  const contact = smoothstep(0.044, 0.078, screwDistance);
  const under = smoothstep(top + 0.0001, top + 0.003, p.y).max(contact);
  const shoulder = smoothstep(0.323, 0.33, q.x).mul(smoothstep(0.823, 0.812, q.y))
    .mul(smoothstep(0.415, 0.41, q.x));
  // Knurl the long shoulders with two rows of tiny blind holes.
  const row = abs(abs(q.x.sub(0.369)).sub(0.014));
  const holes = length(vec2(row.mul(31), fract(p.z.mul(31).add(0.5)).sub(0.5)));
  const perforation = shoulder.mul(smoothstep(0.241, 0.072, holes)).mul(detailFade(footprint, 31));
  const ordinal = positionWorld.z.div(6).round().add(1).add(step(0, positionWorld.x).mul(3));
  const plate = vec2(p.x.div(0.412).add(0.5), p.z.sub(fastener.z).div(0.112).add(0.5));
  const address = vec2(plate.x, ordinal.add(plate.y.clamp(0, 1)).div(6).oneMinus());
  const ink = crisp(texture(serials(), address)).r.mul(smoothstep(0.881, 0.908, p.z));
  const paint = mix(a.xyz, color('#CAA064'), ink);
  const tint = paint.mul(grain.mul(3.1).add(1).clamp(0.52, 1.34)).mul(under.mul(0.7).add(0.3))
    .mul(perforation.mul(-0.88).add(1));
  const n = normalWorld;
  const eye = cameraPosition.sub(positionWorld).normalize();
  const reflection = reflect(eye.negate(), n);
  const strip = exp(abs(reflection.x.sub(0.36)).mul(9.4).pow2().negate()).mul(max(reflection.y, 0));
  const bevel = smoothstep(0.06, 0.64, n.y).mul(smoothstep(0.99, 0.83, n.y));
  const bars = smoothstep(0.311, 0.301, q.x).mul(smoothstep(0.872, 0.848, q.y));
  const brassEdge = bevel.mul(smoothstep(0.2, 0.9, a.w));
  // A soft box grazes the bevels, including only a small arc of each washer.
  const gleam = exp(reflection.x.sub(0.29).mul(4).pow2().negate());
  const edge = brassEdge.mul(gleam.mul(1.9).add(0.079))
    .add(bars.mul(bevel).mul(exp(p.x.sub(eye.x.mul(0.31)).mul(3.12).pow2().negate()).mul(2.74).add(0.36)));
  const fill = color('#FDD4AC').mul(a.w.max(0).mul(0.68).add(n.y.mul(0.129)).add(strip.mul(1.63)))
    .add(color('#FBE0C9').mul(edge.mul(2.68).add(0.148)));
  const stepZ = p.z.sub(p.z.div(pitch).round().clamp(-4, 4).mul(pitch));
  const clear = smoothstep(0.013, 0.067, abs(stepZ));
  const window = exp(p.x.add(eye.x.mul(0.17)).div(0.196).pow2().negate())
    .mul(exp(p.z.add(eye.z.mul(0.32)).div(0.77).pow2().negate()));
  const ribs = cos(p.z.mul(2 * Math.PI * 94).add(eye.z.mul(6))).mul(detailFade(footprint, 94));
  const drive = TABLE_LIGHT.lock.mul(0.63).add(1);
  const beam = window.mul(1.56).add(0.134).mul(clear.mul(0.63).add(0.37)).mul(drive)
    .mul(ribs.mul(0.19).add(1)).mul(smoothstep(0.32, 0.217, q.x));
  m.colorNode = tint;
  m.aoNode = under.mul(0.82).add(0.18);
  m.emissiveNode = tint.mul(fill).add(color('#FFB956').mul(beam).mul(glass)).mul(level);
  m.roughnessNode = float(0.38).sub(grain.mul(1.19)).sub(bevel.mul(0.15)).add(perforation.mul(0.21)).clamp(0.2, 0.79);
  m.normalNode = proceduralBump(grain.mul(0.0028).sub(perforation.mul(0.0032)).sub(ink.mul(0.0014))
    .add(ribs.mul(glass).mul(0.00069)));

  const g = casting();
  // A playing camera often sees just the far pair. It need not submit
  // the other four. All three rows still share the same casting and finish.
  const lights = new THREE.Group();
  lights.name = 'aisle-lamps';
  const matrix = new THREE.Matrix4();
  const finish = studio(m, 0.81);
  for (const z of VAULT.aisleZ) {
    const pair = new THREE.InstancedMesh(g, finish, 2);
    pair.matrixAutoUpdate = false;
    pair.setMatrixAt(0, matrix.makeTranslation(-VAULT.aisleX, TABLE.floorY, z));
    pair.setMatrixAt(1, matrix.makeTranslation(VAULT.aisleX, TABLE.floorY, z));
    boundDraw(pair, instanceBoxes(pair));
    lights.add(pair);
  }
  return lights;
}
