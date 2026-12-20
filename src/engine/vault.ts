import * as THREE from 'three/webgpu';
import { abs, attribute, color, exp, float, length, max, normalWorld, positionWorld, smoothstep, vec2 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TABLE } from './layout';

/** World coordinates of the built-in lights, shared with the reflections on the floor. */
export const VAULT = {
  back: -17,
  doorY: 2.15,
  radius: 3.88,
  jambX: 4.77,
  pierX: [8.5, 16],
  pierZ: -11.5,
  pierLightZ: -10.2,
  sideX: 25.5,
  sidePitch: 6,
  aisleX: 12.65,
  aisleZ: [-6, 0, 6],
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
  const shadow = float(1).sub(exp(lip.mul(-5.4)).mul(0.84));
  const fall = smoothstep(5.85, 5.32, x).mul(smoothstep(VAULT.back + 1, VAULT.back, p.z));
  const foot = exp(x.div(h.mul(0.37).add(0.34)).pow2().negate()).mul(exp(h.mul(-0.9)));
  const wash = color('#FFCA89').mul(beam.mul(6.6).add(pool.mul(5.6)).add(foot.mul(4.8))).add(color('#B7CEE0').mul(0.31));
  // Narrow blades of light on the side piers, alternating with bronze ventilation screens.
  const step = VAULT.sidePitch;
  const sideZ = p.z.sub(VAULT.back).div(step);
  const along = sideZ.sub(sideZ.round()).mul(step);
  const side = exp(along.div(h.mul(0.12).add(0.21)).pow2().negate()).mul(exp(h.mul(-0.47)));
  const ends = color('#FFC183').mul(side.mul(7.5)).add(color('#ADC5E0').mul(0.21)).mul(smoothstep(VAULT.sideX - 0.1, VAULT.sideX, x));
  material.emissiveNode = (material.colorNode as THREE.Node<'vec3'>).mul(wash.mul(shadow).mul(fall).add(ends)).mul(level);
}

/**
 * The back doors have the table's dial at architectural scale. Each half-ring ends at its own reveal.
 * Bronze ribs divide the banks into bays. In the aisles, floor lanterns are let into louvred steel covers.
 * All trim shares one draw. Its vertices carry both a metal colour and light from the nearest fixture.
 */
export function vaultHardware(level: Level): THREE.Mesh {
  const pieces: THREE.BufferGeometry[] = [];
  const steel = '#34363A', shadow = '#111419', bronze = '#987754', edge = '#CEA470';
  const base = TABLE.floorY;
  const { back, radius, doorY, jambX } = VAULT;
  const part = (g: THREE.BufferGeometry, x: number, y: number, z: number, tone: string, light: number, angle = 0): void => {
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(tone);
    const tint = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) c.toArray(tint, 3 * i);
    g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    g.setAttribute('wash', new THREE.BufferAttribute(new Float32Array(n).fill(light), 1));
    if (angle) g.rotateZ(angle);
    g.translate(x, y, z);
    pieces.push(g);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, tone: string, light = 0, roll = 0) =>
    part(new THREE.BoxGeometry(w, h, d), x, y, z, tone, light, roll);

  for (const sign of [-1, 1]) {
    const seam = 0.079;
    const angle = sign < 0 ? Math.PI / 2 + seam : -Math.PI / 2 + seam;
    const span = Math.PI - 2 * seam;
    const hoop = (r: number, width: number, z: number, tone: string, light: number) => {
      part(new THREE.RingGeometry(r - width / 2, r + width / 2, 96, 1, angle, span), 0, doorY, back + z, tone, light);
    };
    hoop(radius, 0.44, 0.04, shadow, 0);
    hoop(radius, 0.29, 0.063, steel, 0.37);
    hoop(radius + 0.114, 0.029, 0.092, bronze, 0.75);
    hoop(radius - 0.1, 0.022, 0.092, bronze, 0.55);
    part(new THREE.TorusGeometry(radius, 0.05, 8, 96, span), 0, doorY, back + 0.12, bronze, 0.44, angle);
    // Graduations deep in the chase. Two heavy dogs at the horizontal diameter.
    for (let i = -10; i <= 10; i++) {
      const a = i * Math.PI / 24;
      const r = radius - 0.16;
      box(i % 3 === 0 ? 0.128 : 0.065, 0.021, 0.037,
        sign * r * Math.cos(a), doorY + r * Math.sin(a), back + 0.084, edge, 0.22, sign * a);
      if (i % 5 !== 0) continue;
      const px = sign * radius * Math.cos(a), py = doorY + radius * Math.sin(a);
      box(0.5, 0.18, 0.23, px, py, back + 0.135, steel, 0.24, sign * a);
      box(0.44, 0.079, 0.026, px, py, back + 0.26, bronze, 0.38, sign * a);
    }
    // A socket for each leaf. Keep the centre of the fissure visible to the shaft pass.
    box(0.63, 0.5, 0.15, sign * 0.59, doorY, back + 0.105, shadow);
    box(0.52, 0.36, 0.16, sign * 0.59, doorY, back + 0.168, steel, 0.32);
    box(0.042, 0.27, 0.02, sign * 0.42, doorY, back + 0.255, edge, 0.5);
    box(0.65, 0.18, 0.32, sign * jambX, base + 1.17, back + 0.22, bronze, 0.16);
    box(0.46, 0.036, 0.22, sign * jambX, base + 1.271, back + 0.24, '#FFDCA6', 3.4);
    for (const x of [0.24, 5.32]) {
      box(0.06, 8.26, 0.083, sign * x, 1.87, back + 0.043, shadow, 0.12);
      box(0.018, 8.23, 0.026, sign * x, 1.87, back + 0.09, bronze, 0.29);
    }
    // Tall jambs and rails delimiting the stacks.
    for (let bay = 0; bay <= 5; bay++) {
      const x = sign * (5.6 + bay * 3.68);
      box(0.16, 8.19, 0.65, x, 1.85, back + 0.326, shadow, 0.09);
      box(0.054, 8.14, 0.044, x, 1.85, back + 0.66, bronze, 0.11);
      if (bay === 5) continue;
      const mid = x + sign * 1.84;
      for (const y of [-2.18, 1.84]) {
        box(3.56, 0.092, 0.24, mid, y, back + 0.506, steel, 0.24);
        box(3.42, 0.016, 0.026, mid, y - 0.042, back + 0.627, bronze, 0.57);
      }
    }
    for (const x of VAULT.pierX) {
      // The lighting cans sit just in front of the pier's shoe.
      box(1.82, 0.085, 1.84, sign * x, base + 0.45, VAULT.pierZ, steel, 0.38);
      box(1.8, 0.026, 1.8, sign * x, base + 0.505, VAULT.pierZ, bronze, 0.32);
      for (const side of [-1, 1]) {
        box(0.086, 16, 0.08, sign * x + side * 0.736, base + 8.5, VAULT.pierZ + 0.75, steel, 0.2);
        box(0.022, 16, 0.015, sign * x + side * 0.72, base + 8.5, VAULT.pierZ + 0.798, bronze, 0.12);
      }
    }
    // Returns along the side walls. Fluted vents alternate with lit concrete piers. Keep
    // the housings closed on the ends: the long shots look almost tangentially along them.
    const sideX = (out: number) => sign * (VAULT.sideX - out);
    for (let bay = 0; bay < 5; bay++) {
      const z = back + VAULT.sidePitch * (bay + 0.5);
      box(0.38, 9.7, 4.12, sideX(0.19), 2.45, z, shadow, 0.09);
      box(0.63, 0.28, 4.27, sideX(0.315), 7.24, z, steel, 0.34);
      box(0.04, 0.05, 3.92, sideX(0.57), 7.085, z, edge, 1.17);
      for (let i = -7; i <= 7; i++) {
        const dz = z + i * 0.266;
        const rim = Math.abs(i) === 7;
        box(rim ? 0.28 : 0.16, 9.38, rim ? 0.15 : 0.087, sideX(0.44), 2.41, dz, steel, 0.21);
        box(0.018, 9.33, rim ? 0.034 : 0.015, sideX(rim ? 0.58 : 0.53), 2.41, dz, bronze, rim ? 0.36 : 0.18);
      }
      for (let i = 0; i < 6; i++) {
        box(0.16, 0.06, 3.58, sideX(0.43), base + 1.32 + i * 1.56, z, bronze, 0.26);
      }
      box(0.73, 0.12, 0.62, sideX(0.38), base + 1.15, z + VAULT.sidePitch / 2, steel, 0.26);
      box(0.25, 0.04, 0.48, sideX(0.51), base + 1.225, z + VAULT.sidePitch / 2, '#FFD6A0', 2.5);
    }
    for (const z of VAULT.aisleZ) {
      const x = sign * VAULT.aisleX;
      box(0.9, 0.075, 2.14, x, base + 0.037, z, shadow);
      box(0.84, 0.056, 2.08, x, base + 0.063, z, bronze, 0.78);
      box(0.75, 0.029, 1.98, x, base + 0.098, z, shadow);
      box(0.44, 0.018, 1.68, x, base + 0.12, z, '#FFDDA6', 2.6);
      for (let i = -4; i <= 4; i++) box(0.66, 0.029, 0.068, x, base + 0.14, z + i * 0.19, steel, 0.64);
      for (const side of [-1, 1]) box(0.019, 0.018, 1.8, x + side * 0.294, base + 0.155, z, edge, 0.84);
    }
  }
  box(10.98, 0.35, 0.91, 0, 6.82, back + 0.46, steel, 0.27);
  box(10.8, 0.043, 0.034, 0, 6.7, back + 0.91, bronze, 0.38);
  box(1.57, 0.042, 0.27, 0, 6.63, back + 0.68, '#FFDBA9', 2.4);

  const geometry = mergeGeometries(pieces, false);
  for (const g of pieces) g.dispose();
  if (!geometry) throw new Error('Vault trim requires indexed solids');
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.76 });
  const bounce = normalWorld.y.mul(0.32).add(0.76);
  m.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(color('#FFDEB5')).mul(attribute<'float'>('wash', 'float')).mul(level).mul(bounce);
  m.name = 'vault-bronze';
  const mesh = new THREE.Mesh(geometry, m);
  mesh.name = 'vault-hardware';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
