import * as THREE from 'three/webgpu';
import { boundDraw } from './drawBounds';
import {
  abs, attribute, cameraPosition, color, dot, exp, float, max, min, mix, normalWorld,
  Fn, positionGeometry, positionPrevious, positionWorld, smoothstep, texture, uniform, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TABLE } from './layout';
import { VAULT } from './vault';
import { andoConcreteMaterial, proceduralBump, TABLE_LIGHT } from './materials';
import { tableTextures } from './tableTextures';
import { crisp } from './detail';

const black = '#191B20', iron = '#3A3737', bronze = '#987756', gold = '#E8C28E', light = '#FFE0B1';

/** Draw the lift as a continuation of the entrance metalwork. Its two bronze
 * leaves slide into real pockets between the jamb and the car, along local X. */
type Stock = (g: THREE.BufferGeometry, x: number, y: number, z: number, hex: string,
  light: number, wash?: number, travel?: number, pilot?: number) => void;

function liftCar(cut: Stock): void {
  const box = (w: number, h: number, depth: number, x: number, y: number, z: number, hex: string, e: number) =>
    cut(new THREE.BoxGeometry(w, h, depth), x, y, z, hex, e);
  const disc = (r: number, t: number, x: number, y: number, z: number, hex: string, e: number, pilot = 0) =>
    cut(new THREE.CylinderGeometry(r, r, t, 32).rotateX(Math.PI / 2), x, y, z, hex, e, 0, 0, pilot);
  const liner = '#47464A', slate = '#35383F', sand = '#9B8469';

  // Floor, ceiling and rear liner. Split joints line up with the cabinet seam.
  box(7.84, 0.079, 5.34, 0, 0.0395, -3.324, black, 0.22);
  box(7.84, 0.132, 5.29, 0, 7.986, -3.347, black, 0.25);
  box(7.84, 7.94, 0.129, 0, 4.023, -5.937, black, 0.26);
  box(7.33, 7.62, 0.089, 0, 4.024, -5.835, liner, 0.32);
  box(7.25, 0.171, 0.067, 0, 0.195, -5.754, bronze, 0.47);
  for (const s of [-1, 1]) {
    const xx = s * 1.85;
    box(3.683, 0.029, 5.03, xx, 0.085, -3.259, sand, 0.72);
    box(3.681, 0.045, 4.998, xx, 7.91, -3.25, slate, 0.38);
    box(0.61, 0.055, 4.69, xx, 7.871, -3.25, bronze, 0.69);
    box(0.523, 0.029, 4.55, xx, 7.837, -3.25, light, 3.18);

    // Guide behind the front wall, side returns and fluted wainscot.
    box(4.15, 8.11, 0.123, 5.769 * s, 4.055, -0.857, black, 0.32);
    box(0.176, 7.99, 5.24, s * 3.791, 4.02, -3.397, black, 0.34);
    box(0.089, 2.67, 4.928, s * 3.706, 1.435, -3.276, bronze, 0.38);
    box(0.112, 7.78, 0.545, s * 3.654, 3.998, -5.511, bronze, 0.52);
    for (let i = 0; i < 21; i++) {
      const z = -1.148 - 0.194 * i;
      box(0.113, 4.938, 0.084, s * 3.657, 5.32, z, slate, 0.29);
      box(0.021, 4.928, 0.048, s * 3.594, 5.32, z + 0.017, bronze, 0.51);
    }
    box(0.086, 7.86, 0.183, s * 3.648, 4.025, -0.944, bronze, 0.81);
    box(0.039, 7.84, 0.046, s * 3.604, 4.025, -0.917, gold, 0.84);
    // Handrail returns and tubular corner joints.
    cut(new THREE.CylinderGeometry(0.084, 0.084, 4.027, 12).rotateX(Math.PI / 2), s * 3.344, 2.736, -3.383, gold, 1.03);
    cut(new THREE.TorusGeometry(0.175, 0.084, 10, 12, Math.PI / 2).rotateZ(s === 1 ? -Math.PI / 2 : Math.PI)
      .rotateX(Math.PI / 2), s * 3.169, 2.736, -5.396, gold, 1.03);
    for (const z of [-1.77, -4.67]) {
      box(0.121, 0.38, 0.174, s * 3.621, 2.473, z, bronze, 0.63);
      box(0.289, 0.078, 0.097, s * 3.476, 2.51, z, gold, 0.76);
      box(0.086, 0.157, 0.089, s * 3.344, 2.606, z, bronze, 0.93);
    }
  }
  cut(new THREE.CylinderGeometry(0.084, 0.084, 6.338, 12).rotateZ(Math.PI / 2), 0, 2.736, -5.571, gold, 1.03);
  for (const x of [-2.57, 0, 2.57]) {
    box(0.198, 0.421, 0.074, x, 2.456, -5.755, bronze, 0.63);
    box(0.094, 0.094, 0.197, x, 2.504, -5.647, gold, 0.84);
    box(0.094, 0.165, 0.085, x, 2.605, -5.571, bronze, 0.81);
    disc(0.034, 0.013, x, 2.339, -5.713, black, 0.24);
  }

  // Raised figures with a chamfer wide enough to take a highlight from the roof.
  const path = new THREE.Shape();
  path.moveTo(-0.49, 0.7);
  path.lineTo(0.542, 0.7);
  path.lineTo(0.542, 0.512);
  path.lineTo(-0.064, -0.7);
  path.lineTo(-0.322, -0.7);
  path.lineTo(0.281, 0.5);
  path.lineTo(-0.49, 0.5);
  path.closePath();
  const seven = mergeVertices(new THREE.ExtrudeGeometry(path, {
    depth: 0.102, bevelThickness: 0.022, bevelSize: 0.016, bevelSegments: 1,
  }));
  const zero = new THREE.LatheGeometry([
    [0.679, 0], [0.702, 0.018], [0.702, 0.108], [0.674, 0.14],
    [0.525, 0.14], [0.498, 0.116], [0.498, 0.022], [0.517, 0],
  ].map(([r, z]) => new THREE.Vector2(r, z)), 56).rotateX(Math.PI / 2);
  for (const [g, x] of [[zero, -0.59], [seven, 0.723]] as const) {
    cut(g.clone().scale(1.025, 1.025, 0.12), x, 5.496, -5.786, black, 0.137);
    cut(g, x, 5.56, -5.754, gold, 0.95);
  }

  // The call light uses the door motor's value, independent of the lock behind the table.
  box(0.57, 1.826, 0.087, 4.73, 4.336, 0.049, bronze, 0.81);
  box(0.517, 1.768, 0.022, 4.73, 4.336, 0.1, black, 0.26);
  for (const y of [3.812, 4.814]) {
    disc(0.216, 0.028, 4.73, y, 0.124, iron, 0.28);
    disc(0.204, 0.049, 4.73, y, 0.156, bronze, 0.49);
    cut(new THREE.TorusGeometry(0.181, 0.017, 8, 32), 4.73, y, 0.18, gold, 0.61);
    disc(0.164, 0.034, 4.73, y, 0.187, black, 0.28);
  }
  disc(0.143, 0.05, 4.73, 3.812, 0.222, bronze, 0.39);
  cut(new THREE.CylinderGeometry(0.123, 0.144, 0.02, 32).rotateX(Math.PI / 2),
    4.73, 3.812, 0.256, gold, 0.68);
  disc(0.118, 0.009, 4.73, 3.812, 0.267, bronze, 0.99);
  disc(0.151, 0.037, 4.73, 4.814, 0.218, '#9C420D', 0.19, 0.82);
  cut(new THREE.SphereGeometry(0.134, 32, 12, 0, Math.PI).scale(1, 1, 0.66),
    4.73, 4.814, 0.232, '#DA660C', 0.33, 0, 0, 1);
  cut(new THREE.TorusGeometry(0.102, 0.0048, 6, 32), 4.73, 4.814, 0.29, '#FF9931', 0.51, 0, 0, 0.58);
}

/** The other end of the hall. A pair of bronze leaves in a deep concrete reveal,
 * framed by three reflected pools on each side. Local +z looks into the room. */
export function vestibule(level: THREE.UniformNode<'float', number>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'vestibule';
  group.position.set(0, TABLE.floorY, VAULT.entry);
  group.rotation.y = Math.PI;
  group.updateMatrix();
  group.matrixAutoUpdate = false;
  const x = abs(positionGeometry.x), y = positionGeometry.y;
  const warm = color('#FFD096');
  const cool = color('#BBD4F1');
  const [a, b, d] = VAULT.uplightX;
  const dx = min(abs(x.sub(a)), min(abs(x.sub(b)), abs(x.sub(d))));
  const pools = exp(dx.div(y.mul(0.167).add(0.38)).pow2().negate()).mul(exp(y.mul(-0.355)));
  const above = exp(y.sub(8.39).abs().mul(-1.3));
  const stone = andoConcreteMaterial('#635D55');
  const halo = exp(x.mul(0.47).pow2().negate()).mul(above);
  const ceiling = exp(y.sub(11.62).abs().mul(-0.73)).mul(0.36);
  const relief = max(abs(positionGeometry.x.sub(4.73)).sub(0.284), abs(y.sub(4.36)).sub(0.91));
  const call = exp(positionGeometry.x.sub(4.73).mul(1.59).pow2().negate()
    .sub(y.sub(4.81).mul(1.5).pow2())).mul(TABLE_LIGHT.entry);
  const fill = warm.mul(pools.mul(8.26).add(halo.mul(2.07)).add(ceiling).add(call.mul(1.22))).add(cool.mul(0.31));
  stone.emissiveNode = (stone.colorNode as THREE.Node<'vec3'>).mul(fill).mul(level)
    .mul(smoothstep(-0.02, 0.14, relief).mul(0.67).add(0.33));
  const concrete: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];
  const wall = (w: number, h: number, deep: number, xx: number, yy: number, z: number) => {
    concrete.push(new THREE.BoxGeometry(w, h, deep).translate(xx, yy, z));
  };
  const cut: Stock = (g, xx, yy, z, hex, e, wash = 0, travel = 0, pilot = 0) => {
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(hex);
    const alloy = new Float32Array(3 * n);
    const drive = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) {
      c.toArray(alloy, i * 3);
      drive[4 * i] = e;
      drive[4 * i + 1] = wash;
      drive[4 * i + 2] = travel;
      drive[4 * i + 3] = pilot;
    }
    g.setAttribute('stock', new THREE.BufferAttribute(alloy, 3));
    g.setAttribute('drive', new THREE.BufferAttribute(drive, 4));
    metal.push(g.translate(xx, yy, z));
  };
  const box = (w: number, h: number, deep: number, xx: number, yy: number, z: number, hex: string, e: number, leaf = 0, angle = 0) =>
    cut(new THREE.BoxGeometry(w, h, deep).rotateZ(angle), xx, yy, z, hex, e, leaf);

  wall(53, 21.76, 1, 0, 19.12, -0.5);
  box(52, 0.41, 0.62, 0, 11.74, 0.31, black, 0.29);
  box(51.6, 0.055, 0.033, 0, 11.59, 0.619, bronze, 0.46);
  liftCar(cut);
  box(8.33, 0.346, 1.058, 0, 8.206, -0.079, iron, 0.57);
  box(8.16, 0.065, 0.112, 0, 8.085, 0.417, bronze, 1.07);
  box(4.46, 0.065, 0.22, 0, 7.999, -0.115, light, 3.16);
  // A low sill and three parallel brass tracks, extending into the jambs.
  box(8.22, 0.068, 1.46, 0, 0.034, -0.042, bronze, 0.43);
  for (const z of [-0.337, -0.026, 0.281]) {
    box(7.98, 0.014, 0.08, 0, 0.074, z, black, 0.33);
    box(7.98, 0.016, 0.036, 0, 0.085, z + 0.027, gold, 0.61);
  }

  for (const s of [-1, 1]) {
    wall(22.615, 8.24, 0.29, s * 15.193, 4.12, -0.145);
    const leaf = (w: number, h: number, depth: number, xx: number, z: number, hex: string, e: number, wash: number) =>
      cut(new THREE.BoxGeometry(w, h, depth), s * xx, 4.049, z, hex, e, wash, s * 3.533);
    leaf(3.819, 7.89, 0.206, 1.917, -0.526, '#846044', 0.26, 1);
    leaf(0.052, 7.89, 0.034, 0.04, -0.414, bronze, 0.39, 0.72);
    if (s === 1) leaf(0.118, 7.89, 0.051, 0.007, -0.65, black, 0.21, 0);
    for (let i = 0; i < 3; i++) {
      const px = 3.194 + 0.144 * i;
      leaf(0.062, 7.84, 0.052, px, -0.398, black, 0.19, 0);
      leaf(0.015, 7.82, 0.023, px + 0.026, -0.369, gold, 0.36, 0.18);
    }
    box(0.371, 8.24, 0.714, s * 3.92, 4.12, 0.085, iron, 0.54);
    box(0.078, 8.04, 0.132, s * 3.791, 4.02, 0.394, bronze, 0.91);
    box(0.051, 7.97, 0.051, s * 3.804, 3.985, 0.001, light, 1.93);
    // Inset double-slash seal above the lift, same angle as the verdict stamp.
    box(0.376, 1.566, 0.125, s * 0.342, 9.634, 0.057, black, 0.15, 0, -0.367);
    box(0.295, 1.455, 0.14, s * 0.342, 9.634, 0.115, bronze, 0.86, 0, -0.367);
    box(0.239, 1.393, 0.047, s * 0.342, 9.634, 0.187, gold, 1.93, 0, -0.367);

    for (const px of VAULT.uplightX) {
      box(0.995, 0.106, 0.722, s * px, 0.053, 0.567, iron, 0.78);
      box(0.826, 0.044, 0.476, s * px, 0.127, 0.516, bronze, 0.51);
      box(0.645, 0.042, 0.349, s * px, 0.158, 0.516, light, 3.71);
    }
    // Bronze fins towards the ends. A single downlight over each fan, set back
    // inside its channel, grazes just the front edges of the blades.
    for (let i = 0; i < 3; i++) {
      const xx = (8.75 + 6.51 * i) * s;
      box(4.072, 10.77, 0.24, xx, 5.385, 0.119, black, 0.35);
      box(4.382, 0.38, 0.866, xx, 10.819, 0.433, iron, 0.43);
      box(4.213, 0.071, 0.117, xx, 10.701, 0.819, bronze, 0.63);
      box(2.1, 0.043, 0.186, xx, 10.609, 0.698, light, 2.67);
      for (let n = -7; n <= 7; n++) {
        const axis = xx + n * 0.257;
        box(0.097, 10.4, 0.41, axis, 5.382, 0.443, iron, 0.35);
        box(0.075, 10.4, 0.036, axis, 5.382, 0.656, bronze, 0.19);
        box(0.014, 10.4, 0.038, axis - 0.03, 5.382, 0.666, gold, 0.27);
      }
      box(4.22, 0.28, 0.768, xx, 0.14, 0.384, black, 0.41);
      box(4.145, 0.062, 0.092, xx, 0.219, 0.735, bronze, 0.76);
    }
  }

  const skin = new THREE.MeshStandardNodeMaterial({ metalness: 0.81 });
  skin.name = 'vestibule:bronze';
  const base = attribute<'vec3'>('stock', 'vec3');
  const drive = attribute<'vec4'>('drive', 'vec4');
  const open = TABLE_LIGHT.entry;
  const previous = uniform(0);
  skin.positionNode = Fn(() => {
    positionPrevious.assign(positionGeometry.add(vec3(drive.z.mul(previous), 0, 0)));
    return positionGeometry.add(vec3(drive.z.mul(open), 0, 0));
  })();
  const dir = cameraPosition.sub(positionWorld).normalize();
  const p = positionGeometry;
  // The tool marks travel with the bronze while the pools of light stay put.
  const sx = p.x.add(drive.z.mul(open)), ax = abs(sx);
  const st = vec2(p.x.add(p.z.mul(0.31)).mul(0.51), p.y.sub(p.z.mul(0.63)).mul(1.46));
  const grain = crisp(texture(tableTextures().tempered, st)).r.sub(0.382);
  const blade = abs(x.sub(8.75).sub(x.sub(8.75).div(6.51).round().clamp(0, 2).mul(6.51)));
  const top = max(float(10.63).sub(y), 0);
  const channel = exp(blade.div(top.mul(0.16).add(0.89)).pow2().negate()).mul(exp(top.mul(-0.67)));
  const rake = exp(ax.div(1.43).pow2().negate()).mul(exp(y.sub(7.76).mul(0.54).min(0)));
  const reed = exp(sx.mul(0.58).sub(dir.x.mul(2.19)).pow2().negate());
  const trace = exp(ax.sub(3.727).abs().mul(-1.77));
  const contact = smoothstep(0.01, 0.64, y);
  const head = smoothstep(7.44, 8.23, y).oneMinus();
  const wash = rake.mul(4.63).add(reed.mul(0.53)).add(trace.mul(1.96)).add(0.153).mul(head);
  const h = max(float(7.96).sub(y), 0);
  const inside = smoothstep(0.68, 0.79, p.z.negate());
  const pair = exp(x.sub(1.85).div(h.mul(0.25).add(0.43)).pow2().negate());
  const fall = exp(h.mul(-0.49));
  const rail = exp(y.sub(2.45).mul(7.3).pow2().negate()).mul(smoothstep(5.58, 5.79, p.z.negate()));
  const car = pair.mul(fall).mul(3.07).add(0.31).add(fall.mul(0.47)).sub(rail.mul(0.39));
  const arrival = smoothstep(0, 0.074, open).mul(drive.w).mul(2.26).mul(normalWorld.z.pow2());
  const foot = smoothstep(0.141, 0.22, y).oneMinus().mul(smoothstep(0.72, 0.89, abs(p.z)).oneMinus());
  const sill = smoothstep(-0.56, 1.15, open.mul(3.71).sub(x)).mul(foot).mul(open).mul(2.18);
  const pass = drive.y.mul(wash).add(drive.x).add(channel.mul(3.57)).add(car.mul(inside))
    .add(arrival).mul(contact.mul(0.48).add(0.52)).add(sill);
  // An elongated highlight along the handrail and a pinpoint on the domed
  // arrival glass. Both follow the eye, even on a static, open lift.
  const key = dir.add(vec3(0.22, 0.87, -0.46)).normalize();
  const spec = dot(normalWorld, key).max(0);
  const lightward = normalWorld.y.mul(0.68).add(0.57).max(0.14);
  const selfLit = smoothstep(2.23, 3.17, drive.x);
  const bounce = mix(normalWorld.y.max(0).mul(0.67).add(0.91), lightward, inside.mul(selfLit.oneMinus()));
  const gleam = spec.pow(52).mul(inside).mul(base).mul(0.92)
    .add(spec.pow(92).mul(drive.w).mul(color('#FFF2C8')).mul(2.29));
  const albedo = base.mul(grain.mul(3.27).add(1).clamp(0.31, 1.92));
  const lit = mix(warm, color('#FFF4DF'), drive.y.mul(0.26).add(inside.mul(0.74)));
  skin.colorNode = albedo;
  skin.emissiveNode = albedo.mul(lit).mul(bounce).mul(pass).add(gleam).mul(level)
    .mul(TABLE_LIGHT.lock.mul(0.32).add(1));
  skin.roughnessNode = float(0.42).sub(grain.mul(1.26)).clamp(0.24, 0.69);
  skin.normalNode = proceduralBump(grain.mul(0.007));

  // The wall is behind the camera during play. The door stroke stays inside
  // the wall's box at all times, whereas a sphere would overlap most of the hall.
  const add = (name: string, parts: THREE.BufferGeometry[], material: THREE.Material) => {
    const g = mergeGeometries(parts)!;
    for (const piece of parts) piece.dispose();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    boundDraw(mesh);
    group.add(mesh);
    return mesh;
  };
  add('entry-concrete', concrete, stone);
  add('entry-bronze', metal, skin).onAfterRender = () => { previous.value = open.value; };
  return group;
}
