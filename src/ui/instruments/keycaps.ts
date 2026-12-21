import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, color, cos, exp, float, length, max, mix, normalWorld,
  instanceIndex, positionGeometry, positionWorld, reflect, smoothstep, step, texture, uint, uniformArray, varying, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { crisp } from '../../engine/detail';
import { detailFade, pixelFootprint } from '../../engine/materials';
import { tableTextures } from '../../engine/tableTextures';
import { disc, lieDown, loft, rounded, type Outline, type Section } from './machining';
import { enamelSurface, well, type EnamelState, type Lens } from './finishes';

type F = THREE.Node<'float'>;
type RGB = THREE.Node<'vec3'>;

/** All dimensions are local to the moving cap. The porcelain and the gold
 * rolled over the edge share the same draw and the same spring. */
export const KEY = {
  w: 1.306, d: 1.475, top: 0.15, radius: 0.098,
  gap: 0.026, chamfer: 0.015, well: 0.17,
  artW: 232, artH: 262, pilot: 0.116,
} as const;

// Centre of the 60px circle in the printed artboard, in cap coordinates.
const coinX = (0.5 - 46 / KEY.artW) * KEY.w;
const coinY = (0.5 - 45 / KEY.artH) * KEY.d;
const coinR = KEY.w * 28 / KEY.artW;
const rule = (0.5 - 114 / KEY.artH) * KEY.d;

class Stamp {
  private parts: THREE.BufferGeometry[] = [];

  add(plan: Outline, cut: Section, index: number, x = 0, y = 0, cap = false, segs = 4) {
    const g = loft(plan, cut, { cap, segs }).translate(x, y, 0);
    const stock = new Float32Array(g.getAttribute('position').count).fill(index);
    g.setAttribute('trim', new THREE.BufferAttribute(stock, 1));
    this.parts.push(g);
  }

  finish(height = 0): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    for (const piece of this.parts) piece.dispose();
    return lieDown(g.translate(0, 0, height));
  }
}

/** Enamel, a recessed seam, a rolled brass wire, then the dished face. The
 * roundel and the inward pointing triangular index sit proud of that face. */
export function keyCap(w: number, d: number, face: THREE.MeshPhysicalNodeMaterial): THREE.BufferGeometry {
  const part = new Stamp();
  const o = rounded(w, d, KEY.radius);
  part.add(o, [
    [0, -0.307, 0.084], [-0.001, -0.168, 0.16], [-0.003, -0.133, 0.28],
    [-0.006, -0.119, 0.52], [-0.004, -0.112, 0.77],
    [-0.009, -0.062, 0.84], [-0.012, -0.044, 0.97], [-0.02, -0.026, 1],
    [-0.027, -0.018, 0.88], [-0.032, -0.016, 0.27],
  ], 0);
  part.add(o, [
    [-0.032, -0.016, 0.22], [-0.034, -0.008, 0.73], [-0.038, -0.004, 1],
    [-0.044, -0.004, 1], [-0.049, -0.009, 0.68], [-0.051, -0.016, 0.17],
  ], 1);
  part.add(o, [
    [-0.051, -0.016, 0.38], [-0.055, -0.007, 0.86], [-0.061, -0.002, 0.99],
    [-0.07, 0, 1.045], [-0.092, -0.0007, 1.018], [-0.155, -0.004, 0.997],
  ], 0, 0, 0, true);
  const category = w === KEY.w;
  if (category) {
    part.add(disc(coinR), [
      [0.009, -0.005, 0.23], [0.006, 0.001, 0.52], [0.003, 0.006, 1],
      [-0.003, 0.007, 1], [-0.008, 0.003, 0.76], [-0.011, -0.005, 0.16],
    ], 1, coinX, coinY, false, 8);
    part.add([{ x: -0.054, y: 0.035, r: 0.005 }, { x: 0, y: -0.06, r: 0.004 },
      { x: 0.054, y: 0.035, r: 0.005 }], [
      [0, -0.006, 0.12], [0, 0.002, 0.47], [-0.008, 0.011, 1],
      [-0.014, 0.011, 1], [-0.025, 0.002, 0.33],
    ], 1, 0, rule, true, 2);
    part.add(disc(0.013), [[0, -0.002, 0.31], [-0.002, 0.007, 1], [-0.007, 0.009, 0.79]],
      1, -0.536, -0.623, true, 2);
  } else if (d === KEY.d) {
    // The full reroll cap carries the same maker's punch as the drawer.
    const punch = rounded(0.024, 0.075, 0.005).map(({ x, y, r }) => ({ x: x + y * 0.36, y, r }));
    for (const sign of [-1, 1]) {
      part.add(punch, [[0, -0.005, 0.18], [0, 0.002, 0.59], [-0.004, 0.006, 1]],
        1, sign * 0.028, -0.58, true, 2);
      part.add(rounded(0.28, 0.011, 0.004), [[0, -0.005, 0.28], [-0.002, 0.003, 0.75]],
        1, sign * 0.24, -0.58, true, 2);
    }
  }
  finishCap(face, category);
  return part.finish(KEY.top);
}

function finishCap(m: THREE.MeshPhysicalNodeMaterial, category: boolean): void {
  const p = positionGeometry, n = normalWorld;
  const trim = attribute<'float'>('trim', 'float').clamp(0, 1);
  const open = attribute<'float'>('ao', 'float').clamp(0, 1);
  const foot = pixelFootprint(p);
  const plane = step(KEY.top - 0.007, p.y);
  const eye = cameraPosition.sub(positionWorld).normalize();
  const reflected = reflect(eye.negate(), n);
  const glint = exp(reflected.x.add(0.39).mul(4.3).pow2().negate())
    .add(exp(reflected.z.sub(0.38).mul(6.7).pow2().negate()).mul(0.73));
  const axis = p.z.add(p.y.mul(0.48)).add(p.x.mul(0.36));
  const grain = crisp(texture(tableTextures().tempered, vec2(p.x.mul(0.57), axis.mul(1.86)))).r.sub(0.382);
  const film = exp(axis.sub(eye.x.mul(0.45)).sub(0.024).mul(3.21).pow2().negate());
  const glaze = grain.mul(1.11).add(1).add(film.mul(0.065)).mul(plane).add(plane.oneMinus());
  // Hairlines follow the key, fading continuously below the pixel footprint.
  let ink: F = float(0), rim: F = float(0);
  if (category) {
    const centre = vec2(p.x.sub(coinX), p.z.add(coinY));
    const r = length(centre);
    const shade = smoothstep(0.162, 0.146, r).mul(smoothstep(0.11, 0.15, r));
    const w = foot.mul(0.56).max(0.001);
    const x = abs(p.x);
    const span = smoothstep(0.554, 0.546, x).mul(smoothstep(0.066, 0.077, x));
    const line = smoothstep(w.add(0.0038), float(0.0038).sub(w), abs(p.z.add(rule))).mul(span);
    const i = p.x.div(0.041).round().clamp(-2, 2);
    const tick = max(abs(p.x.sub(i.mul(0.041))).sub(0.0035),
      abs(p.z.sub(0.618)).sub(float(0.016).add(step(abs(i), 0.1).mul(0.013))));
    const marks = smoothstep(w, w.negate(), tick);
    ink = max(line, marks).mul(detailFade(foot, 16)).mul(0.82).add(shade.mul(0.47)).mul(plane);
    rim = smoothstep(0.154, 0.129, r).mul(plane);
  }
  const enamel = glaze.mul(ink.oneMinus()).mul(rim.mul(-0.046).add(1));
  const brass = color('#E6B677').mul(grain.mul(1.57).add(1)).mul(open);
  const edge = brass.mul(glint.mul(2.56).add(0.29)).mul(open);
  m.colorNode = mix((m.colorNode as RGB).mul(enamel), brass, trim);
  m.emissiveNode = mix((m.emissiveNode as RGB).mul(enamel)
    .add(color('#FFE5B5').mul(film.mul(0.044).mul(plane)).mul(grain.mul(7).add(1).max(0))), edge, trim);
  m.roughnessNode = mix((m.roughnessNode as F).sub(plane.mul(0.16)).sub(grain.mul(0.61)).clamp(0.24, 0.77), float(0.245), trim);
  m.metalnessNode = mix(m.metalnessNode as F, float(0.89), trim);
  m.specularIntensityNode = mix(m.specularIntensityNode as F, float(1), trim);
}

/** A fluted light guide under the skirt and a cut jewel in the stationary
 * deck. The existing well signal drives both, down to the individual switch. */
export function keySeat(w: number, d: number, under: Lens, signal?: THREE.Node<'vec4'>): THREE.BufferGeometry {
  const part = new Stamp();
  const { gap, chamfer, well, radius } = KEY;
  const e = gap + chamfer;
  part.add(rounded(w + 2 * e, d + 2 * e, radius + e), [
    [0, 0.0005, 0.13], [-0.008, -0.003, 0.29], [-chamfer, -chamfer, 0.19],
    [-chamfer, -0.021, 0.74], [-chamfer, -0.049, 1],
    [-chamfer, -0.091, 0.72], [-chamfer, -well, 0.31], [-chamfer - 0.09, -well, 0.19],
  ], 0, 0, 0, false, 5);
  if (w === KEY.w) {
    const y = -d / 2 - KEY.pilot;
    part.add(disc(0.054), [[0, 0.0002, 0.16], [-0.003, 0.008, 0.78], [-0.009, 0.012, 1],
      [-0.014, 0.012, 0.95], [-0.019, 0.005, 0.31], [-0.023, 0.005, 0.13]],
    1, 0, y, false, 3);
    part.add(disc(0.035), [[0, 0.004, 0.27], [-0.002, 0.015, 0.77], [-0.014, 0.026, 0.91],
      [-0.022, 0.03, 1]], 2, 0, y, true, 2);
    for (const s of [-1, 1]) for (let j = 0; j < 3; j++) {
      const o = rounded(0.007, 0.043, 0.0019);
      part.add(o, [[0, 0.0001, 0.47], [-0.001, 0.0018, 0.82]], 1, (0.114 + j * 0.022) * s, y, true, 1);
    }
  }
  finishSeat(under, signal);
  return part.finish();
}

function finishSeat(lens: Lens, signal?: THREE.Node<'vec4'>): void {
  const m = lens.material, p = positionGeometry;
  const v = attribute<'float'>('trim', 'float');
  const jewel = step(1.5, v);
  const gold = step(0.5, v).sub(jewel);
  const lit = attribute<'float'>('ao', 'float').clamp(0, 1);
  const eye = cameraPosition.sub(positionWorld).normalize();
  const glint = reflect(eye.negate(), normalWorld);
  const hot = exp(glint.x.sub(0.17).mul(5.3).pow2().negate())
    .mul(exp(glint.z.sub(0.41).mul(3.1).pow2().negate()));
  const ribs = cos(p.x.add(p.z).mul(Math.PI * 94).add(eye.x.mul(4.4))).mul(detailFade(pixelFootprint(p), 47));
  const bead = exp(p.y.add(0.043).mul(48).pow2().negate()).mul(0.74).add(0.25);
  const flare = hot.mul(0.93).add(0.28);
  const colour = signal ? signal.rgb : lens.color as unknown as RGB;
  const core = lit.mul(lit).mul(signal ? signal.w : lens.intensity);
  const glass = mix(colour, color('#FFEDCF'), hot.mul(0.19).add(lit.mul(0.11)));
  const bronze = color('#E6AC6B').mul(lit);
  const shine = float(0.39).add(hot.mul(2.4));
  const stripe = ribs.mul(0.3).add(1).mul(bead);
  m.colorNode = mix(m.colorNode as RGB, bronze, gold);
  m.emissiveNode = mix(glass.mul(core).mul(mix(stripe, flare, jewel))
    .add(vec3(0.96, 0.89, 0.81).mul(jewel.mul(hot).mul(0.84))), bronze.mul(shine), gold);
  m.roughnessNode = float(0.39).sub(jewel.mul(0.24)).sub(gold.mul(0.13));
}

interface Plunger {
  group: THREE.Group;
  face: EnamelState;
  under: Pick<Lens, 'color' | 'intensity'>;
}

/** One draw of seven moving caps and one of seven stationary sockets.
 * The individual transforms remain the source of truth for the DOM pins.
 * Only translations are instanced, so the pressed edge retains its normal. */
export class KeyBank {
  readonly moving: THREE.InstancedMesh;
  readonly sockets: THREE.InstancedMesh;
  private readonly paints: THREE.Vector4[];
  private readonly signals: THREE.Vector4[];

  constructor(tray: THREE.Group, xs: number[], z: number, floor: number) {
    const n = xs.length;
    this.paints = Array.from({ length: 3 * n }, () => new THREE.Vector4());
    this.signals = Array.from({ length: n }, () => new THREE.Vector4());
    const palette = uniformArray<'vec4'>(this.paints, 'vec4');
    const index = instanceIndex.mul(uint(3));
    const ink = varying(palette.element(index));
    const beam = varying(palette.element(index.add(uint(1))));
    const foot = varying(palette.element(index.add(uint(2))));
    const face = enamelSurface('y', KEY.d / 2, {
      ink: ink.rgb, glow: ink.w, flare: beam.rgb, metal: beam.w, footLight: foot.rgb, renewed: foot.w,
    });
    this.moving = new THREE.InstancedMesh(keyCap(KEY.w, KEY.d, face), face, n);
    this.moving.name = 'key-caps';
    this.moving.castShadow = this.moving.receiveShadow = true;
    this.moving.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const lamp = well('#000000', 0);
    const signal = varying(uniformArray<'vec4'>(this.signals, 'vec4').element(instanceIndex));
    const socket = keySeat(KEY.w, KEY.d, lamp, signal);
    this.sockets = new THREE.InstancedMesh(socket, lamp.material, n);
    this.sockets.name = 'key-sockets';
    this.sockets.position.y = floor;
    this.sockets.receiveShadow = true;
    const base = new THREE.Matrix4();
    xs.forEach((x, i) => {
      base.makeTranslation(x, 0, z);
      this.moving.setMatrixAt(i, base);
      this.sockets.setMatrixAt(i, base);
    });
    this.moving.computeBoundingSphere();
    this.moving.boundingSphere!.radius += 0.18;
    tray.add(this.moving, this.sockets);
  }

  update(caps: readonly Plunger[]): void {
    const data = this.moving.instanceMatrix;
    let moved = false;
    for (let i = 0; i < caps.length; i++) {
      const { group, face, under } = caps[i]!;
      const y = Math.fround(group.position.y);
      // Y translation in the column-major instance matrix. X/Z never change.
      if (data.getComponent(i, 13) !== y) {
        data.setComponent(i, 13, y);
        moved = true;
      }
      face.sample(this.paints[3 * i]!, this.paints[3 * i + 1]!, this.paints[3 * i + 2]!);
      const c = under.color.value;
      this.signals[i]!.set(c.r, c.g, c.b, under.intensity.value);
    }
    if (moved) data.needsUpdate = true;
  }
}
