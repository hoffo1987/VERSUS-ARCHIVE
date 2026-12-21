import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, color, cos, exp, float, mix, normalWorldGeometry, positionGeometry,
  positionWorld, reflect, smoothstep, step, texture, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { castingPart } from '../../engine/casting';
import { crisp } from '../../engine/detail';
import { BOARD } from '../../engine/layout';
import { detailFade, pixelFootprint } from '../../engine/materials';
import { tableTextures } from '../../engine/tableTextures';
import { brass, graphite, rubber, studio, type Lens } from './finishes';
import { Assembly, clipped, disc, grow, loft, moulding, pierced, rounded, screw, slab, type Section } from './machining';
import { mountScales } from './boardMarks';

const GOLD = '#CD9552';
const STEEL = '#8F8B85';
const GUN = '#3A3B40';
const BLUE = '#153D6C';
const HINGES = [-6.2, 0, 6.2];
const HALF_PI = Math.PI / 2;
const CY = BOARD.middle;
const END = BOARD.W / 2 - 0.095;
const JACK = 7.397;

type RGB = THREE.Node<'vec3'>;

/** Two castings, one rigidly fixed to the chassis and one that rocks about
 * the axle on impact. The fourth stock channel grades polished highlights. */
function alloy(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.87 });
  const a = attribute<'vec4'>('stock', 'vec4'), sleeve = step(2, a.w);
  const sheen = a.w.sub(sleeve.mul(2));
  const p = positionGeometry, n = normalWorldGeometry;
  const q = vec2(p.x.add(p.z.mul(0.39)), p.y.add(p.z.mul(0.84)));
  const grain = crisp(texture(tableTextures().tempered, q.mul(vec2(0.65, 2.46)))).r.sub(0.382);
  const ray = reflect(positionWorld.sub(cameraPosition).normalize(), n);
  const glow = exp(ray.y.sub(0.68).mul(5.2).pow2().negate())
    .add(exp(abs(ray.x).sub(0.43).mul(8.7).pow2().negate()).mul(0.58));
  const rough = grain.mul(1.46);
  const tone = a.rgb.mul(grain.mul(2.4).add(0.97).max(0.4));
  const angle = atan(p.y, p.z.add(1e-6)).mul(15);
  const axial = p.x.mul(139);
  const cut = smoothstep(-0.49, 0.39, cos(axial.add(angle))).mul(
    smoothstep(-0.6, 0.65, cos(axial.sub(angle)))).mul(1.38).sub(0.52);
  const teeth = cut.mul(sleeve).mul(detailFade(pixelFootprint(p), 22));
  m.colorNode = tone.mul(teeth.mul(0.73).add(1));
  m.roughnessNode = float(0.51).sub(sheen.mul(0.22)).sub(rough).sub(teeth.mul(0.23)).clamp(0.19, 0.57);
  m.emissiveNode = tone.mul(glow.mul(0.93).add(0.29)).mul(sheen).mul(teeth.mul(1.12).add(0.84).max(0));
  m.name = 'board:turned-metal';
  return studio(m, 1);
}

/** Axial sections use [radius, distance along shaft, ambient light].
 * The roll of the brush follows the circumference on both sides. */
function spindle(section: Section, vertical = false, cap = false, segs = 4) {
  const g = loft(disc(0.1), section.map(([r, z, k]) => [r - 0.1, z, k]), { segs, cap, brush: 'along' });
  return vertical ? g.rotateX(-HALF_PI) : g.rotateY(HALF_PI);
}

class Casting {
  private parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, tint: string, light: number, x: number, y = 0, z = 0): void {
    this.parts.push(castingPart(g, tint, light).translate(x, y, z));
  }

  bolt(x: number, y: number, z: number, r: number, reverse = false, top = false): void {
    const { seat, head } = screw(r, 1.74 * x + 3.17 * y + z, r > 0.031 ? 24 : 12);
    for (const piece of [head, seat]) {
      if (reverse) piece.rotateY(Math.PI);
      if (top) piece.rotateX(-HALF_PI);
    }
    this.add(seat, GOLD, 0.86, x, y, z);
    this.add(head, BLUE, 0.73, x, y, z);
  }

  into(root: THREE.Object3D, stock: THREE.Material, name: string) {
    const body = new THREE.Mesh(mergeGeometries(this.parts)!, stock);
    body.name = name;
    body.castShadow = body.receiveShadow = true;
    root.add(body);
    for (const g of this.parts) g.dispose();
    this.parts.length = 0;
  }
}

/** The lamp is a fluted half cylinder held under four real bands. A dark
 * ruby (or sapphire) core is visible even with the instrument at rest. */
function lampTube(frame: Casting, parts: Assembly, lamp: Lens, x: number) {
  const p = positionGeometry;
  const m = lamp.material;
  const eye = cameraPosition.sub(positionWorld).normalize();
  const ray = reflect(eye.negate(), normalWorldGeometry);
  const gain = lamp.intensity;
  const tint = lamp.color as unknown as RGB;
  // A turn indicator on both sides. A short annular light pipe sits in
  // the contact's groove, on the same lamp circuit as the front tube.
  const back = step(p.z, -0.25);
  const u = mix(p.x.sub(x), abs(p.x).sub(JACK), back), v = p.y.sub(CY);
  const fine = detailFade(pixelFootprint(p), 36);
  const phase = mix(u.mul(317), atan(v, u.add(1e-6)).mul(48), back);
  const flute = cos(phase.add(eye.x.mul(2.25))).mul(fine);
  const line = exp(u.sub(eye.x.mul(0.019)).mul(74).pow2().negate());
  const core = float(1).sub(smoothstep(0.029, 0.068, abs(u)));
  const focus = exp(ray.x.add(0.147).mul(6.6).pow2().negate());
  const bead = exp(abs(v).sub(0.374).mul(14).pow2().negate());
  const balance = flute.mul(0.25).add(mix(core.mul(0.51).add(bead.mul(0.29)).add(0.39), float(0.76), back));
  const glass = mix(tint.pow(2.2).mul(0.62), color('#FFF4CE'), line.mul(0.052).add(focus.mul(0.05)));
  m.colorNode = tint.mul(0.15);
  m.emissiveNode = glass.mul(balance).mul(gain).add(vec3(0.96, 0.84, 0.68).mul(focus.mul(0.31)));
  m.roughnessNode = float(0.23).sub(flute.mul(0.08));
  m.name = 'board:fluted-glass';

  const dock = rounded(0.164, 1.19, 0.066);
  parts.add(loft(dock, [[0, 0, 0.14], [-0.004, 0.009, 1], [-0.016, 0.009, 0.81],
    [-0.022, 0.002, 0.09]], { cap: true, segs: 3 }), rubber(), x, CY);
  const tube = new THREE.CylinderGeometry(0.063, 0.063, 0.978, 18, 1, true, -HALF_PI, Math.PI);
  parts.add(tube, lamp.material, x, CY, 0.014);
  const pipe = loft(disc(0.267), [[0, 0.015, 0.19], [-0.002, 0.029, 0.77],
    [-0.008, 0.034], [-0.017, 0.034], [-0.023, 0.029], [-0.025, 0.015, 0.27]], { segs: 9 });
  parts.add(pipe.rotateY(Math.PI), lamp.material, Math.sign(x) * JACK, CY, -0.402);
  for (const sign of [-1, 1]) {
    const y = CY + sign * 0.507;
    frame.add(spindle([[0.009, -0.059, 0.49], [0.068, -0.059, 0.27], [0.076, -0.05, 0.9], [0.076, 0.05, 1],
      [0.07, 0.059, 0.91], [0.058, 0.059, 0.37]], true, true, 5), GOLD, 0.87, x, y, 0.014);
    for (const offset of [-0.028, 0.028])
      frame.add(spindle([[0.075, -0.005, 0.33], [0.078, 0, 0.64], [0.075, 0.005, 0.26]],
        true, false, 4), GUN, 0.26, x, y + offset, 0.014);
    frame.add(spindle([[0.062, -0.023, 0.23], [0.071, -0.017, 1], [0.071, 0.014, 0.91],
      [0.062, 0.023, 0.34]], true, false, 5), GOLD, 0.87, x, CY + sign * 0.156, 0.014);
    frame.bolt(x, CY + sign * 0.649, 0, 0.033);
  }
}

/** A ferrule around the fixed spindle, with a circular lathe cut and a
 * short knurled grip for opening the coupling. */
function shaft(mount: Casting, frame: Casting) {
  mount.add(spindle([[0.054, -7.595], [0.054, 7.595]], false, false, 5), STEEL, 0.85, 0);
  for (const sign of [-1, 1]) {
    const cap = spindle([[0.053, -0.049, 0.28], [0.071, -0.049, 0.22], [0.113, -0.035, 0.75],
      [0.122, -0.027, 1], [0.122, 0.041], [0.112, 0.051], [0.089, 0.051, 0.83],
      [0.084, 0.042, 0.22], [0.063, 0.042, 0.23], [0.06, 0.048, 0.84]],
    false, true, 6);
    if (sign < 0) cap.rotateY(Math.PI);
    mount.add(cap, GOLD, 0.94, sign * 7.59);
    for (let i = 0; i < 32; i++) {
      const t = i * Math.PI / 16;
      const fluting = new THREE.BoxGeometry(0.069, 0.008, 0.011).rotateX(t);
      mount.add(fluting, GOLD, 0.61, sign * 7.595, Math.cos(t) * 0.122, Math.sin(t) * 0.122);
    }
    const plug = screw(0.027, 0.15, 24);
    mount.add(plug.seat.rotateY(sign * HALF_PI), GUN, 0.35, sign * 7.638);
    mount.add(plug.head.rotateY(sign * HALF_PI), BLUE, 0.8, sign * 7.638);
  }

  for (const x of HINGES) {
    // The tongue turns with the body about X. The cheeks either side of it
    // are fixed, and their soles key into the rear chamfer of the tabletop.
    const tongue = rounded(0.286, 0.237, 0.033);
    frame.add(slab(tongue, 0.14, 0.016, { segs: 2 }), GUN, 0.36, x, 0.126, -0.058);
    frame.add(spindle([[0.102, -0.165, 0.22], [0.118, -0.158], [0.118, 0.158],
      [0.102, 0.165, 0.22]], false, false, 5), GUN, 0.65, x);
    for (const s of [-1, 1])
      frame.add(spindle([[0.116, -0.022, 0.41], [0.121, -0.017],
        [0.121, 0.017], [0.116, 0.022, 0.36]]), GOLD, 0.87, x + s * 0.114);

    const foot = clipped(0.904, 0.625, [0.065, 0.065, 0.026, 0.026], 0.025);
    mount.add(slab(foot, 0.073, 0.016, { segs: 2 }).rotateX(-HALF_PI),
      GUN, 0.41, x, -0.125, 0.166);
    mount.add(loft(grow(foot, 0.006), [[0, 0, 0.31], [-0.002, 0.013, 0.89],
      [-0.012, 0.018, 0.63]], { cap: true, segs: 1 }).rotateX(-HALF_PI),
    GOLD, 0.66, x, -0.198, 0.166);
    for (const s of [-1, 1]) {
      const a = x + s * 0.224;
      const cheek = rounded(0.101, 0.229, 0.019);
      mount.add(slab(cheek, 0.165, 0.011, { segs: 1 }), GUN, 0.46, a, -0.053, 0.081);
      mount.add(spindle([[0.055, -0.052, 0.23], [0.105, -0.052, 0.3], [0.127, -0.044, 0.72],
        [0.127, 0.044, 0.97], [0.105, 0.052, 0.35], [0.055, 0.052, 0.15]], false, false, 5), BLUE, 0.56, a);
      mount.add(spindle([[0.126, -0.013, 0.41], [0.131, -0.008],
        [0.131, 0.008], [0.126, 0.013, 0.41]]), GOLD, 0.74, a);
      mount.bolt(a, -0.084, 0.095, 0.022);
      mount.bolt(x + s * 0.343, -0.125, 0.201, 0.029, false, true);
      // The service sleeve rides on the shaft between the sole and the stop.
      const centre = x + s * 0.504;
      mount.add(spindle([[0.053, -0.222, 0.17], [0.082, -0.222, 0.26], [0.103, -0.204, 0.97],
        [0.103, 0.204, 0.97], [0.082, 0.222, 0.22], [0.053, 0.222, 0.11]], false, false, 5), GOLD, 2.71, centre);
      for (const side of [-1, 1]) {
        const pos = centre + side * 0.175;
        mount.add(spindle([[0.099, -0.039, 0.41], [0.109, -0.032],
          [0.109, 0.032], [0.099, 0.039, 0.36]]), GOLD, 0.93, pos);
        mount.add(spindle([[0.1, -0.026, 0.51], [0.112, -0.019],
          [0.112, 0.019], [0.1, 0.026, 0.33]]), BLUE, 0.66, pos);
      }
    }
  }
}

function cover(frame: Casting, parts: Assembly, plan: ReturnType<typeof clipped>, cy: number) {
  parts.add(loft(grow(plan, -0.06), [[0, 0, 0.67], [-0.027, 0.004, 0.84],
    [-0.034, 0, 0.28], [-0.052, 0, 0.29], [-0.059, 0.008, 1],
    [-0.077, 0.014, 0.87], [-0.155, 0.014, 0.62]], { cap: true, segs: 3 })
    .rotateY(Math.PI), graphite(), 0, cy, -0.36);
  // A real metal back. Seven folded louvers on either side discharge above
  // the service gauges. The maker's tablet occupies the centre land.
  for (const sign of [-1, 1]) {
    const x = sign * 4.69;
    const vent = clipped(3.83, 1.024, 0.133, 0.028);
    parts.add(slab(vent, 0.044, 0.013, { segs: 2 }).rotateY(Math.PI), rubber(), x, CY, -0.387);
    frame.add(loft(vent, [[0.021, 0, 0.2], [0.019, 0.019, 0.79], [0.012, 0.024],
      [-0.015, 0.024], [-0.023, 0.01, 0.15]], { segs: 2 }).rotateY(Math.PI),
    GUN, 0.64, x, CY, -0.374);
    for (let j = -3; j <= 3; j++) {
      const row = CY + j * 0.125;
      const w = 3.654 - (Math.abs(j) === 3 ? 0.154 : 0);
      frame.add(new THREE.BoxGeometry(w, 0.019, 0.145).rotateX(-0.74), GUN, 0.49, x, row, -0.424);
      frame.add(new THREE.BoxGeometry(w, 0.015, 0.023).rotateX(-0.74),
        j === 3 ? GOLD : STEEL, 0.47, x, row - 0.043, -0.473);
    }
    const pillar = sign * JACK;
    parts.add(slab(clipped(0.94, 1.203, 0.128, 0.017), 0.038, 0.019,
      { segs: 2 }).rotateY(Math.PI), graphite(), pillar, CY, -0.402);
    for (const s of [-1, 1]) {
      frame.bolt(pillar, CY + s * 0.478, -0.402, 0.034, true);
      frame.bolt(sign * 2.518, CY + s * 0.623, -0.374, 0.031, true);
    }
    // Threaded locking ring, recessed socket and five contacts.
    frame.add(loft(disc(0.334), [[0, -0.005, 0.11], [-0.013, 0.028], [-0.031, 0.038],
      [-0.062, 0.038], [-0.068, 0.015, 0.22], [-0.091, 0.015, 0.13],
      [-0.098, 0.064], [-0.123, 0.064], [-0.13, 0.033, 0.41]], { segs: 9 })
      .rotateY(Math.PI), GOLD, 0.74, pillar, CY, -0.402);
    // Grip cuts on the lip, with a larger datum at twelve o'clock.
    for (let j = 0; j < 20; j++) {
      const t = j * Math.PI / 10;
      frame.add(new THREE.BoxGeometry(j ? 0.012 : 0.037, 0.023, 0.004).rotateZ(-t),
        j ? GUN : BLUE, 0.34, pillar + Math.sin(t) * 0.287, CY + Math.cos(t) * 0.287, -0.44);
    }
    frame.add(loft(disc(0.209), [[0, 0.009, 0.22], [-0.038, 0.033, 0.67]],
      { cap: true, segs: 6 }).rotateY(Math.PI), GUN, 0.26, pillar, CY, -0.402);
    for (let j = 0; j < 5; j++) {
      const t = j * Math.PI * 0.4;
      const px = pillar + 0.123 * Math.sin(t), py = CY + 0.123 * Math.cos(t);
      frame.add(loft(disc(0.042), [[0, -0.001, 0.14], [-0.004, 0.007], [-0.015, 0.007, 0.4]],
        { segs: 3 }).rotateY(Math.PI), STEEL, 0.51, px, py, -0.435);
      frame.add(loft(disc(0.028), [[0, 0, 0.17], [-0.002, 0.027], [-0.007, 0.032]],
        { cap: true, segs: 3 }).rotateY(Math.PI), GOLD, 0.87, px, py, -0.435);
    }
    for (const h of [0.364, 1.696]) {
      for (const pos of [3.023, 6.535, 7.913])
        frame.bolt(sign * pos, h, -0.374, 0.027, true);
    }
  }

  const plate = clipped(4.62, 1.056, 0.12, 0.024);
  parts.add(slab(plate, 0.046, 0.028, { segs: 2 }).rotateY(Math.PI), graphite(), 0, CY, -0.408);
  parts.add(loft(grow(plate, -0.055), [[0, -0.001, 0.24], [-0.006, 0.009],
    [-0.017, 0.009], [-0.022, -0.001, 0.35]], { segs: 2 }).rotateY(Math.PI), brass(), 0, CY, -0.408);
  for (const x of [-2.114, 2.114]) for (const h of [-0.334, 0.334])
    frame.bolt(x, CY + h, -0.408, 0.032, true);
}

/** Keep the screen, the seat hit targets, the hinges and the collision
 * plane registered to the same BOARD pivot. The raised rail is trim. */
export function mountBoard(root: THREE.Group, body: THREE.Group, lamps: [Lens, Lens], w: number, h: number, recess: number) {
  const parts = new Assembly();
  const stock = alloy();
  const base = new Casting(), frame = new Casting();
  const cy = CY + 0.023;
  const plan = clipped(BOARD.W + 0.08, BOARD.H + 0.088, 0.185, 0.045);
  const pw = w + 0.07, ph = h + 0.07;
  const pocket = rounded(pw, ph, 0.07);

  parts.add(loft(plan, [[-0.06, -0.36, 0.3], [0, -0.301, 0.6], [0, -0.263, 0.86],
    [-0.013, -0.255, 0.27], [-0.013, -0.244, 0.24], [0, -0.235, 0.92], [0, -0.078, 0.96],
    [-0.006, -0.047, 1], [-0.034, -0.019, 0.83], [-0.035, -0.009, 0.68],
    [-0.043, -0.002, 1], [-0.05, 0, 1]], { segs: 3 }), graphite(), 0, cy);
  parts.add(pierced(grow(plan, -0.05), [{ x: 0, y: CY - cy, w: pw, h: ph, r: 0.07 }]), graphite(), 0, cy);
  parts.add(loft(pocket, [[0, 0, 0.36], [-0.006, -recess * 0.5, 0.25],
    [-0.008, -recess - 0.004, 0.08], [-0.05, -recess - 0.004, 0.06]]), rubber(), 0, CY);
  parts.add(moulding(grow(pocket, 0.026), 0.046, 0.034, 8), brass(), 0, CY);
  parts.add(loft(grow(plan, -0.011), [[0, -0.257, 0.39], [0.009, -0.254],
    [0.009, -0.246], [0, -0.243, 0.36]], { segs: 2 }), brass(), 0, cy);

  for (const s of [-1, 1]) {
    lampTube(frame, parts, lamps[s < 0 ? 0 : 1], END * s);
    for (const x of [3.74, 5.94, 7.882]) frame.bolt(s * x, CY + 0.837, 0, 0.028);
    for (const x of [3.1, 6.2]) frame.bolt(s * x, CY - 0.809, 0, 0.022);
  }
  frame.bolt(0, CY - 0.809, 0, 0.022);
  shaft(base, frame);
  cover(frame, parts, plan, cy);
  mountScales(parts);
  parts.into(body);
  base.into(root, stock, 'feet');
  frame.into(body, stock, 'couplings');
}
