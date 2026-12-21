import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, positionGeometry, texture, vec2 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { castingPart } from '../../engine/casting';
import { crisp } from '../../engine/detail';
import { boundDraw } from '../../engine/drawBounds';
import { DRAWER } from '../../engine/layout';
import { proceduralBump, TABLE_LIGHT } from '../../engine/materials';
import { tableTextures } from '../../engine/tableTextures';
import { studio } from './finishes';
import { clipped, disc, loft, rounded, screw } from './machining';

const { shoe, homeY, homeZ, openY, openZ, tilt, hingeY } = DRAWER;
const pivotHeight = homeY + hingeY;
// Pivot in the tray's own frame. Pick its station so the two ends of the
// stroke share a horizontal track. The rise comes entirely from rotation.
export const PIVOT = (openY - homeY - hingeY * (1 - Math.cos(tilt))) / Math.sin(tilt);
const start = homeZ + PIVOT;
const travel = openZ + PIVOT * Math.cos(tilt) + hingeY * Math.sin(tilt) - start;
const ease = THREE.MathUtils.smoothstep;
const blue = '#1A3261', steel = '#8F949C', brass = '#C5914D', iron = '#323848', seam = '#0F1116';

function finish(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const stock = attribute<'vec4'>('stock', 'vec4');
  const p = positionGeometry;
  const grain = crisp(texture(tableTextures().tempered,
    vec2(p.x.add(p.z).mul(0.42), p.y.mul(2.94).add(p.z.mul(1.43))))).r.sub(0.385);
  const base = stock.rgb.mul(grain.mul(2.75).add(1).clamp(0.21, 1.8));
  m.colorNode = base;
  m.metalnessNode = stock.w;
  m.roughnessNode = mix(float(0.62), float(0.29), stock.w).sub(grain.mul(0.84)).clamp(0.21, 0.74);
  m.normalNode = proceduralBump(grain.mul(0.0025));
  m.emissiveNode = base.mul(color('#FFDFB1')).mul(stock.w.mul(0.33)).mul(TABLE_LIGHT.frontFill);
  m.name = 'deck:slide';
  return studio(m, 0.71);
}

/** One rigid draw for each independently moving part, including its fixings. */
class Stock {
  private pieces: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, alloy: string, metal: number, x: number, y: number, z: number) {
    this.pieces.push(castingPart(g, alloy, metal).translate(x, y, z));
  }

  mesh(name: string, mat: THREE.Material): THREE.Mesh {
    const geometry = mergeGeometries(this.pieces, false)!;
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    boundDraw(mesh);
    return mesh;
  }
}

/** Two short leaves run behind the score. Their long edges overlap in
 * separate tracks so there is no slit of light through the lower fascia. */
function shutter(lower: boolean, mat: THREE.Material): THREE.Mesh {
  const stock = new Stock();
  const h = lower ? 0.342 : 0.335;
  const w = DRAWER.w + 0.084;
  stock.add(loft(clipped(w, h, 0.021, 0.006), [
    [-0.008, 0, 0.25], [0, 0.007, 0.7], [0, 0.014], [-0.01, 0.02, 0.74],
    [-0.026, 0.02, 0.6], [-0.034, 0.016, 0.39], [-0.046, 0.016, 0.41],
    [-0.05, 0.018, 0.68],
  ], { segs: 2, cap: true, capAo: 0.61 }), iron, 0.68, 0, 0, 0);
  // A pair of guide lines runs into the catch at the centre.
  for (const s of [-1, 1]) {
    const y = lower ? 0.071 : -0.07;
    const x = s * 4.12;
    stock.add(loft(rounded(7.244, 0.027, 0.009), [
      [0, 0, 0.25], [-0.003, 0.002, 0.76],
    ], { cap: true, segs: 2 }), seam, 0.38, x, y, 0.018);
    stock.add(new THREE.BoxGeometry(7.216, 0.009, 0.002), brass, 0.83, x, y - 0.005, 0.02);
    const bolt = screw(0.046, 0.14 + s * (lower ? 0.36 : 0.69), 24);
    stock.add(bolt.seat, brass, 0.86, s * 7.886, 0, 0.018);
    stock.add(bolt.head, blue, 0.8, s * 7.886, 0, 0.018);
  }
  if (lower) {
    stock.add(loft(clipped(0.867, 0.229, 0.052, 0.01), [
      [0, 0, 0.24], [-0.005, 0.004, 0.71], [-0.014, 0.004], [-0.02, 0.002, 0.41],
    ], { segs: 2, cap: true }), seam, 0.59, 0, 0, 0.018);
    for (const s of [-1, 1]) {
      const slash = loft(rounded(0.047, 0.157, 0.009), [[0, 0, 0.25], [-0.003, 0.004]],
        { segs: 2, cap: true });
      stock.add(slash.rotateZ(-0.37), brass, 0.96, s * 0.055, 0, 0.02);
    }
  } else {
    for (let i = -3; i <= 3; i++) {
      const wide = i === 0;
      stock.add(new THREE.BoxGeometry(wide ? 0.024 : 0.014, wide ? 0.1 : 0.052, 0.003),
        brass, 0.82, i * 0.097, -0.087, 0.02);
    }
  }
  const mesh = stock.mesh(lower ? 'key-shutter-bottom' : 'key-shutter-top', mat);
  mesh.position.z = DRAWER.gate + (lower ? 0.046 : 0);
  return mesh;
}

/** Steel intermediate track and bronze inner slide. Both sides of a stage
 * travel together. The trunnion rolls above the rail at constant height. */
function rails(inner: boolean, mat: THREE.Material): THREE.Mesh {
  const stock = new Stock();
  const length = inner ? 0.534 : 1.749;
  const z = inner ? -0.211 : homeZ + 0.956;
  const centre = inner ? 0.258 : 0.328;
  for (const sign of [-1, 1]) {
    const x = sign * shoe;
    for (const hand of [-1, 1]) {
      const strip = loft(clipped(length, 0.108, 0.017, 0.005), [
        [-0.013, -0.03, 0.3], [0, -0.025], [0, 0.023], [-0.008, 0.031, 0.82],
        [-0.016, 0.031, 0.42], [-0.02, 0.026, 0.62],
      ], { cap: true, segs: 2 });
      const px = x + hand * centre;
      stock.add(strip.rotateY(hand * Math.PI / 2), inner ? brass : steel, 0.77, px, 0, z);
      stock.add(new THREE.BoxGeometry(0.003, 0.027, length - 0.225), seam, 0.44, px + hand * 0.027, 0, z);
      if (inner) {
        const cap = loft(disc(0.048), [[0, 0, 0.26], [0, 0.004], [-0.006, 0.008], [-0.021, 0.008, 0.45]],
          { segs: 4, cap: true });
        stock.add(cap.rotateY(hand * Math.PI / 2), steel, 0.97, px + hand * 0.026, 0, 0);
      } else {
        for (const side of [-1, 1]) {
          const pin = screw(0.021, side * 0.61, 12);
          const turn = hand * Math.PI / 2;
          const pz = z + side * (length / 2 - 0.066);
          stock.add(pin.seat.rotateY(turn), brass, 0.93, px + hand * 0.027, 0, pz);
          stock.add(pin.head.rotateY(turn), blue, 0.73, px + hand * 0.027, 0, pz);
        }
      }
    }
    if (inner) {
      stock.add(new THREE.CylinderGeometry(0.031, 0.031, 0.462, 16).rotateZ(Math.PI / 2),
        steel, 0.91, x, 0, 0);
    }
  }
  const mesh = stock.mesh(inner ? 'key-trunnions' : 'key-guides', mat);
  mesh.position.y = pivotHeight;
  return mesh;
}

/** One motion used by play, inspection and the film. First the two leaves
 * nest, then the tray clears the lintel and finally the keys tip towards
 * the player. Reversing the drawer at any point retraces the same path. */
export class DrawerSlide {
  private readonly top: THREE.Mesh;
  private readonly bottom: THREE.Mesh;
  private readonly inner: THREE.Mesh;
  private readonly outer: THREE.Mesh;
  /** A keeper holds the switches down until their back edges are clear. */
  limit = -0.088;
  private last = -1;

  constructor(scene: THREE.Scene, private readonly tray: THREE.Group) {
    const mat = finish();
    this.top = shutter(false, mat);
    this.bottom = shutter(true, mat);
    this.inner = rails(true, mat);
    this.outer = rails(false, mat);
    scene.add(this.top, this.bottom, this.outer, this.inner);
    this.set(0);
  }

  set(stroke: number): void {
    const s = THREE.MathUtils.clamp(stroke, 0, 1);
    if (s === this.last) return;
    this.last = s;
    const opening = ease(s, 0, 0.16);
    this.top.position.y = -1.121 + 0.378 * ease(s, 0.056, 0.16);
    this.bottom.position.y = -1.438 + 0.68 * opening;
    this.top.visible = this.bottom.visible = opening < 1;
    this.inner.visible = this.outer.visible = this.tray.visible = s > 0;
    const slide = ease(s, 0.16, 0.858);
    const axis = start + travel * slide;
    const a = tilt * ease(s, 0.838, 1);
    this.limit = -0.088 + 0.23 * ease(s, 0.859, 0.976);
    const sin = Math.sin(a), cos = Math.cos(a);
    // Keep the intermediate rail short of the rolled underside at full tilt.
    this.outer.position.z = (axis - start) * 0.402;
    this.inner.position.z = axis;
    this.tray.rotation.x = a;
    this.tray.position.set(0, pivotHeight - hingeY * cos + PIVOT * sin, axis - hingeY * sin - PIVOT * cos);
    const y = this.tray.position.y - 0.169 * cos - DRAWER.d * sin;
    const z = this.tray.position.z - 0.169 * sin + DRAWER.d * cos;
    TABLE_LIGHT.drawer.value.set(y, z, ease(z, 3.32, 4.93));
  }
}
