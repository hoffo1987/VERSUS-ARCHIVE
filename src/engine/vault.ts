import * as THREE from 'three/webgpu';
import { abs, attribute, color, exp, float, length, max, normalWorld, positionWorld, smoothstep, vec2 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TABLE } from './layout';

/** World coordinates of the built-in lights, shared with the reflections on the floor. */
export const VAULT = {
  back: -17,
  entry: 30.25,
  uplightX: [5.53, 12, 18.52],
  doorY: 2.15,
  radius: 3.88,
  lampRadius: 3.773,
  lampDepth: 0.941,
  jambX: 4.77,
  pierX: [8.5, 16],
  pierZ: -11.5,
  pierLightZ: -10.2,
  shoeHalf: 0.974,
  sidePierX: 19,
  sidePierZ: 1.5,
  sideX: 25.5,
  sidePitch: 6,
  bayCount: 7,
  aisleX: 12.65,
  aisleZ: [-6, 0, 6],
  grateW: 1.017,
  grateD: 2.26,
} as const;

type Level = THREE.UniformNode<'float', number>;

/** Pools cast on the doors by the cornice and the two uplighters. The split in the concrete stays dark
 * above the lamps, so it never draws a line through the round title. No additional light in the scene. */
export function lightDoors(material: THREE.MeshStandardNodeMaterial, level: Level): void {
  const p = positionWorld;
  const x = abs(p.x);
  const h = max(p.y.sub(TABLE.floorY + 1.08), 0);
  const dx = x.sub(VAULT.jambX);
  const spread = h.mul(0.23).add(0.24);
  const beam = exp(dx.div(spread).pow2().negate()).mul(exp(h.mul(-0.49)));
  const fromTop = max(float(6.6).sub(p.y), 0);
  const pool = exp(x.div(fromTop.mul(0.36).add(0.74)).pow2().negate())
    .mul(exp(fromTop.mul(-0.35))).mul(smoothstep(7.05, 6.46, p.y));
  const lip = abs(length(vec2(p.x, p.y.sub(VAULT.doorY))).sub(VAULT.radius));
  const shadow = float(1).sub(exp(lip.sub(0.43).max(0).mul(-5.4)).mul(0.92));
  const fall = smoothstep(5.85, 5.32, x).mul(smoothstep(VAULT.back + 1, VAULT.back, p.z));
  const foot = exp(x.div(h.mul(0.37).add(0.34)).pow2().negate()).mul(exp(h.mul(-0.9)));
  const wash = color('#FFCE8D').mul(beam.mul(8.7).add(pool.mul(4.6)).add(foot.mul(4.8))).add(color('#B7CEE0').mul(0.46));
  // Narrow blades of light on the side piers, alternating with bronze ventilation screens.
  const step = VAULT.sidePitch;
  const sideZ = p.z.sub(VAULT.back).div(step);
  const along = sideZ.sub(sideZ.round()).mul(step);
  const side = exp(along.div(h.mul(0.12).add(0.21)).pow2().negate()).mul(exp(h.mul(-0.47)));
  const ends = color('#FFC183').mul(side.mul(7.5)).add(color('#ADC5E0').mul(0.21)).mul(smoothstep(VAULT.sideX - 0.1, VAULT.sideX, x));
  const arch = x.sub(5.6).div(3.68);
  const over = max(p.y.sub(6.34), 0);
  const soft = exp(arch.sub(0.5).sub(arch.floor()).div(0.29).pow2().negate());
  const returnLight = color('#E0B989').mul(exp(over.mul(-0.77))).mul(soft.mul(0.64).add(0.39))
    .mul(smoothstep(5.35, 5.85, x)).mul(smoothstep(24.47, 23.88, x)).mul(smoothstep(6.14, 6.43, p.y));
  const rail = p.y.sub(9.84).abs();
  const upper = color('#FFD19C').mul(exp(rail.mul(-0.74))).mul(soft.mul(1.43).add(0.081))
    .mul(smoothstep(5.41, 5.94, x)).mul(smoothstep(-16.94, -16.3, p.z).oneMinus());
  const soffit = color('#B88762').mul(exp(p.y.sub(17.16).abs().mul(-0.59))).mul(0.73);
  material.emissiveNode = (material.colorNode as THREE.Node<'vec3'>)
    .mul(wash.mul(shadow).mul(fall).add(ends).add(returnLight).add(upper).add(soffit)).mul(level);
}

/**
 * Bronze architraves and floor lights around the central locking mechanism.
 * Bronze ribs divide the banks into bays. In the aisles, floor lanterns are let into louvred steel covers.
 * All trim shares one draw. Its vertices carry both a metal colour and light from the nearest fixture.
 */
export function vaultHardware(level: Level, drive: Level): THREE.Mesh {
  const pieces: THREE.BufferGeometry[] = [];
  const steel = '#34363A', shadow = '#111419', bronze = '#987754', edge = '#CEA470';
  const base = TABLE.floorY;
  const { back, jambX } = VAULT;
  const part = (g: THREE.BufferGeometry, x: number, y: number, z: number, tone: string, light: number, angle = 0): void => {
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(tone);
    const tint = new Float32Array(3 * n);
    const ao = g.getAttribute('ao');
    for (let i = 0; i < n; i++) {
      const shade = ao?.getX(i) ?? 1;
      tint[i * 3] = c.r * shade;
      tint[i * 3 + 1] = c.g * shade;
      tint[i * 3 + 2] = c.b * shade;
    }
    // Both the packed light and contact shade go with the colour. Don't carry
    // the workshop's brush tangents or unused texture coordinates into the draw.
    g.deleteAttribute('ao');
    g.deleteAttribute('tangent');
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    g.setAttribute('wash', new THREE.BufferAttribute(new Float32Array(n).fill(light), 1));
    if (angle) g.rotateZ(angle);
    g.translate(x, y, z);
    pieces.push(g);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, tone: string, light = 0, roll = 0) =>
    part(new THREE.BoxGeometry(w, h, d), x, y, z, tone, light, roll);

  for (const sign of [-1, 1]) {
    box(0.65, 0.18, 0.32, sign * jambX, base + 1.17, back + 0.22, bronze, 0.16);
    box(0.46, 0.036, 0.22, sign * jambX, base + 1.271, back + 0.24, '#FFDCA6', 3.4);
    // The sill runs to the cut. The lower stone course continues under the cabinets.
    box(5.35, 0.16, 0.63, sign * 2.71, base + 1.02, back + 0.32, steel, 0.53);
    box(5.35, 0.022, 0.031, sign * 2.71, base + 1.078, back + 0.638, edge, 0.84);
    box(0.21, 8.53, 0.54, sign * 5.37, 2.09, back + 0.27, steel, 0.34);
    box(0.043, 8.55, 0.08, sign * 5.305, 2.09, back + 0.531, bronze, 0.41);
    for (const x of [0.24, 5.32]) {
      box(0.06, 8.26, 0.083, sign * x, 1.87, back + 0.043, shadow, 0.12);
      box(0.018, 8.23, 0.026, sign * x, 1.87, back + 0.09, bronze, 0.29);
    }
    // Tall jambs and rails delimiting the stacks.
    const shelf = sign * 14.8;
    box(18.91, 0.11, 1.028, shelf, 6.371, back + 0.518, steel, 0.39);
    box(18.898, 0.032, 0.066, shelf, 6.354, back + 1.023, edge, 0.61);
    box(18.86, 0.028, 0.048, shelf, 5.992, back + 0.941, bronze, 0.43);
    box(18.84, 0.143, 0.66, shelf, 6.497, back + 0.337, shadow, 0.12);
    for (let bay = 0; bay <= 5; bay++) {
      const x = sign * (5.6 + bay * 3.68);
      box(0.16, 8.19, 0.65, x, 1.85, back + 0.326, shadow, 0.09);
      box(0.054, 8.14, 0.044, x, 1.85, back + 0.66, bronze, 0.11);
      box(0.19, 0.188, 0.38, x, 5.856, back + 0.62, steel, 0.38);
      box(0.092, 0.044, 0.125, x, 5.788, back + 0.805, bronze, 0.47);
      box(0.16, 0.36, 0.102, x, 6.156, back + 0.944, steel, 0.64);
      box(0.033, 0.279, 0.014, x, 6.156, back + 1.002, bronze, 0.6);
      if (bay === 5) continue;
      const mid = x + sign * 1.84;
      box(3.55, 0.82, 0.16, mid, base + 0.58, back + 0.42, steel, 0.29);
      box(3.46, 0.052, 0.09, mid, base + 0.93, back + 0.51, bronze, 0.39);
      box(3.5, 0.015, 0.05, mid, 1.779, back + 0.59, '#FFCE88', 0.94);
      for (const y of [-2.18, 1.84]) {
        box(3.56, 0.092, 0.24, mid, y, back + 0.506, steel, 0.24);
        box(3.42, 0.016, 0.026, mid, y - 0.042, back + 0.627, bronze, 0.57);
      }
    }
    for (const x of VAULT.pierX) {
      // The corner rails rise out of the bearing plates.
      for (const side of [-1, 1]) {
        box(0.086, 16, 0.08, sign * x + side * 0.736, base + 8.5, VAULT.pierZ + 0.75, steel, 0.2);
        box(0.022, 16, 0.015, sign * x + side * 0.72, base + 8.5, VAULT.pierZ + 0.798, bronze, 0.12);
      }
    }
    for (const s of [-1, 1]) {
      box(0.08, 16, 0.086, sign * (VAULT.sidePierX - 0.75), base + 8.5, VAULT.sidePierZ + s * 0.736, steel, 0.15);
      box(0.015, 16, 0.022, sign * (VAULT.sidePierX - 0.798), base + 8.5, VAULT.sidePierZ + s * 0.72, bronze, 0.1);
    }
  }
  box(10.98, 0.35, 0.91, 0, 6.82, back + 0.46, steel, 0.27);
  box(11.13, 0.095, 0.96, 0, 7.026, back + 0.48, shadow, 0.26);
  box(10.88, 0.045, 0.085, 0, 6.956, back + 0.949, bronze, 0.45);
  box(10.8, 0.043, 0.034, 0, 6.7, back + 0.91, bronze, 0.38);
  box(1.57, 0.042, 0.27, 0, 6.63, back + 0.68, '#FFDBA9', 2.4);

  const geometry = mergeGeometries(pieces, false);
  for (const g of pieces) g.dispose();
  if (!geometry) throw new Error('Vault trim requires indexed solids');
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.76 });
  const bounce = normalWorld.y.mul(0.32).add(0.76);
  const lamps = smoothstep(TABLE.floorY + 0.18, TABLE.floorY + 0.28, positionWorld.y).oneMinus();
  const intensity = attribute<'float'>('wash', 'float').mul(lamps.mul(drive).mul(0.63).add(1));
  m.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(color('#FFDEB5')).mul(intensity).mul(level).mul(bounce);
  m.name = 'vault-bronze';
  const mesh = new THREE.Mesh(geometry, m);
  mesh.name = 'vault-hardware';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
