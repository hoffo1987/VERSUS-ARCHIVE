import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, color, cos, exp, float, length, mix, positionGeometry, positionWorld,
  smoothstep, step, texture, uv, vec2,
} from 'three/tsl';
import { Assembly, disc, lieDown, loft, pierced, rounded } from '../ui/instruments/machining';
import { blued, brass, graphite, studio } from '../ui/instruments/finishes';
import { Spring } from '../ui/instruments/kit';
import { WORKS, type PlayerId } from './layout';
import { FONT_COND, FONT_MONO, toTexture } from './textures';
import { crisp } from './detail';
import { boundDraw, instanceBoxes } from './drawBounds';
import { TABLE_LIGHT } from './materials';

const { x: offset, z, w, d } = WORKS.counter;
const face = WORKS.top + 0.032;
const wheel = -1.05, pitch = 0.196, radius = 0.257, axle = face - radius - 0.003;
const windowCut = { x: wheel, y: 0, w: 0.404, h: 0.186, r: 0.012 };
const players = [0, 1] as const;
const bank = (p: PlayerId) => p ? offset : -offset;
// The two banks read from the outside in, like the numbers on the wells.
const pilot = (p: PlayerId, i: number) => bank(p) + 0.482 + (p ? 6 - i : i) * 0.133;

/** Fill the cut letters on the same perforated sheet as the bezel, without a decal
 * floating over the metal. ShapeGeometry uses the dimensions of the sheet as UV. */
function inscription(): THREE.MeshPhysicalNodeMaterial {
  const page = document.createElement('canvas');
  page.width = 1024;
  page.height = 192;
  const c = page.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 1024, 192);
  c.fillStyle = '#fff';
  c.font = '510 76px ' + FONT_MONO;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  Array.from('POSTI LIBERI').forEach((letter, i) => c.fillText(letter, 512 + (i - 5.5) * 66, 97));
  for (const x of [49, 975]) c.fillRect(x - 1.5, 33, 3, 126);
  const map = toTexture(page, false);
  map.name = 'vacancy:letters';
  const m = graphite.fresh();
  const q = uv().add(vec2(0.201, 0)).div(vec2(1.23, 0.23)).add(0.5);
  const fill = crisp(texture(map, q)).r;
  const gold = color('#EAD0A0');
  const stock = (m.colorNode as THREE.Node<'vec3'>).mul(0.42);
  // A contact shadow under the bezels and screws, even at grazing incidence.
  const along = uv().x.sub(0.482).div(0.133);
  const local = uv().x.sub(along.round().clamp(0, 6).mul(0.133).add(0.482));
  const nearest = abs(uv().x).sub(1.434).abs().min(abs(local));
  const ambient = smoothstep(0.043, 0.091, length(vec2(nearest, uv().y)));
  m.colorNode = mix(stock, gold, fill);
  m.aoNode = ambient.mul(0.86).add(0.14);
  m.metalnessNode = mix(float(0.94), float(0.57), fill);
  m.emissiveNode = gold.mul(fill).mul(TABLE_LIGHT.frontFill).mul(0.18);
  m.name = 'vacancy:plate';
  return m;
}

/** One full turn carries zero through seven. The seam lies behind the window
 * return at every detent. The tens wheel is mounted on the same axis at zero. */
function drums(): THREE.InstancedMesh {
  const page = document.createElement('canvas');
  page.width = 192;
  page.height = 8 * 208;
  const c = page.getContext('2d')!;
  const stock = c.createLinearGradient(0, 0, page.width, 0);
  for (const [at, tint] of [[0, '#745848'], [0.063, '#E7CDA6'], [0.22, '#F7E5C3'],
    [0.77, '#F7E7C8'], [0.922, '#DEC8AA'], [1, '#604638']] as const) stock.addColorStop(at, tint);
  c.fillStyle = stock;
  c.fillRect(0, 0, page.width, page.height);
  c.textAlign = 'center';
  c.fillStyle = '#1D1B19';
  c.font = '510 148px ' + FONT_COND;
  for (let i = 0; i < 8; i++) {
    const digit = String(i);
    const box = c.measureText(digit);
    c.fillText(digit, 96, 208 * i + 104 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  }
  const map = toTexture(page);
  map.name = 'vacancy:drum';
  map.wrapT = THREE.RepeatWrapping;
  const g = new THREE.CylinderGeometry(radius, radius, pitch - 0.005, 96, 1, true, -Math.PI * 5 / 8).rotateZ(-Math.PI / 2);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.09, roughness: 0.46 });
  const print = crisp(texture(map, vec2(uv().y, uv().x.oneMinus()))).rgb;
  const falloff = smoothstep(0.019, 0.103, abs(positionWorld.z.sub(z)));
  m.colorNode = print.mul(falloff.mul(-0.74).add(1));
  m.aoNode = falloff.mul(-0.67).add(1);
  m.emissiveNode = print.mul(TABLE_LIGHT.frontFill).mul(0.1);
  m.name = 'vacancy:drum';
  const mesh = new THREE.InstancedMesh(g, studio(m, 0.63), 4);
  mesh.receiveShadow = true;
  mesh.name = 'vacancy-drums';
  return mesh;
}

/** Polished facets, a dark retaining lip and a moving reflection of the soft box. */
function jewels(): THREE.InstancedMesh {
  const g = lieDown(loft(disc(0.044), [
    [0, 0], [-0.002, 0.01], [-0.013, 0.018], [-0.021, 0.02],
  ], { segs: 3, cap: true, crease: 21 }));
  g.setAttribute('lit', new THREE.InstancedBufferAttribute(new Float32Array(14).fill(1), 1));
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.41, roughness: 0.154 });
  const q = positionGeometry.xz.div(0.044);
  const v = cameraPosition.sub(positionWorld).normalize();
  const side = step(0, positionWorld.x);
  const tint = mix(color('#D70205'), color('#063CC7'), side);
  const light = attribute<'float'>('lit', 'float');
  const centre = smoothstep(0.078, 0.84, length(q.add(v.xz.mul(0.62)))).oneMinus();
  const glint = exp(length(q.sub(v.xz.mul(0.44)).add(vec2(0.18, 0.31))).mul(8.7).pow2().negate());
  const phase = atan(q.y, q.x.add(1e-6)).mul(8);
  const cut = cos(phase.add(v.x.mul(5))).mul(0.39).add(0.61);
  const ring = exp(length(q).sub(0.73).mul(9.4).pow2().negate());
  m.colorNode = tint.mul(light.mul(0.14).add(0.012));
  m.emissiveNode = tint.mul(centre.mul(0.81).add(cut.mul(ring).mul(0.75)).add(0.09)).mul(light)
    .add(color('#FFF2DA').mul(glint.mul(0.83))).mul(TABLE_LIGHT.frontFill);
  m.name = 'vacancy:jewel';
  const mesh = new THREE.InstancedMesh(g, studio(m, 0.43), 14);
  mesh.name = 'vacancy-lights';
  return mesh;
}

type Row = readonly { readonly occupied: boolean }[];

/** Sensors read the dock latches. Scores, hover, turn indicators and the draft
 * order are independent of this circuit. Only the tour can substitute test pulses. */
export class VacancyRegister {
  private readonly wheels = drums();
  private readonly lamps = jewels();
  private readonly matrix = new THREE.Matrix4();
  private readonly springs = [new Spring(7, 6, 0.71), new Spring(7, 6, 0.71)] as const;
  private readonly sample: [number | null, number | null] = [null, null];
  private readonly target: [number, number] = [7, 7];

  constructor(parent: THREE.Object3D, parts: Assembly) {
    const plate = inscription();
    for (const p of players) {
      const x = bank(p);
      const outline = rounded(w, d, 0.065);
      parts.add(loft(outline, [
        [0, -0.003, 0.18], [-0.006, 0.012, 0.51], [-0.015, 0.018], [-0.035, 0.018, 0.26],
        [-0.038, 0.032], [-0.047, 0.032, 0.96],
      ], { segs: 5, brush: 'along' }), graphite(), x, -z, WORKS.top);
      parts.add(loft(outline, [
        [-0.009, 0.014, 0.37], [-0.014, 0.023], [-0.022, 0.023], [-0.026, 0.017, 0.42],
      ], { segs: 5, brush: 'along' }), brass(), x, -z, WORKS.top);
      parts.add(pierced(rounded(w - 0.094, d - 0.094, 0.018), [windowCut]), plate, x, -z, face);
      parts.screws([[x - 1.434, -z], [x + 1.434, -z]], 0.032, brass(), blued(), face, 24);
      const a = x + wheel;
      parts.add(loft(rounded(windowCut.w, windowCut.h, windowCut.r), [
        [0.012, 0, 0.62], [0.007, 0.005], [0.001, 0.002, 0.85], [0, -0.018, 0.12], [0, -0.028, 0.03],
      ], { segs: 3, brush: 'along' }), graphite(), a, -z, face);
      parts.add(new THREE.BoxGeometry(0.012, 0.199, 0.027), graphite(), a, -z, face - 0.012);
      parts.add(new THREE.BoxGeometry(0.004, 0.189, 0.002), brass(), a, -z, face + 0.002);
      for (let i = 0; i < 7; i++) {
        const px = pilot(p, i);
        parts.add(loft(disc(0.046), [
          [0.013, 0, 0.37], [0.008, 0.009], [0.003, 0.009, 0.84], [-0.003, 0.003, 0.18],
        ], { segs: 3, brush: 'along' }), brass(), px, -z, face);
        this.lamps.setMatrixAt(p * 7 + i, this.matrix.makeTranslation(px, face, z));
      }
      this.wheels.setMatrixAt(p * 2, this.matrix.makeTranslation(a - pitch / 2, axle, z));
      this.spin(p, 7);
    }
    boundDraw(this.wheels, instanceBoxes(this.wheels, 2));
    boundDraw(this.lamps, instanceBoxes(this.lamps, 7));
    parent.add(this.wheels, this.lamps);
  }

  private spin(p: PlayerId, n: number): void {
    this.matrix.makeRotationX(-n * Math.PI / 4).setPosition(bank(p) + wheel + pitch / 2, axle, z);
    this.wheels.setMatrixAt(p * 2 + 1, this.matrix);
    this.wheels.instanceMatrix.needsUpdate = true;
  }

  exhibit(p: PlayerId, free: number | null): void {
    this.sample[p] = free;
  }

  update(rows: readonly [Row, Row], dt: number, still: boolean): void {
    const state = this.lamps.geometry.getAttribute('lit');
    for (const p of players) {
      const row = rows[p], test = this.sample[p];
      let free = 0;
      for (let i = 0; i < 7; i++) {
        const lit = Number(test === null ? !row[i]!.occupied : i < test);
        free += lit;
        const id = 7 * p + i;
        if (state.getX(id) !== lit) {
          state.setX(id, lit);
          state.needsUpdate = true;
        }
      }
      const spring = this.springs[p], old = spring.x;
      // A bulk reset is not a sequence of seven insertions.
      if (still || Math.abs(free - this.target[p]) > 1) spring.set(free);
      else spring.step(free, dt);
      this.target[p] = free;
      if (old !== spring.x) this.spin(p, spring.x);
    }
  }
}
