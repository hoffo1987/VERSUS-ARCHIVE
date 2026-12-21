import * as THREE from 'three/webgpu';
import {
  abs, atan, cameraPosition, color, cos, exp, float, length, mix, normalViewGeometry, normalWorld,
  positionGeometry, positionViewDirection, positionWorld, refract, smoothstep, texture, uniform, vec2,
} from 'three/tsl';
import { aaLine, detailFade, pixelFootprint } from './materials';
import { studio } from '../ui/instruments/finishes';
import { tableTextures } from './tableTextures';

/**
 * Eight overlapping leaves in a recess of the extraction stage. Local x is measured from
 * the spindle at rest. Each cutting edge is y = offset + curvature · x², tangent to the central
 * opening at x = 0. Incline the stock slightly along x so the leaf in front crosses *over* its
 * neighbour. The moving parts stay below the underside of the steel face even fully open.
 */
export const BORE = 0.208;
const N = 8;
const PIN = 0.238;
const OFFSET = 0.022;
const CURVE = 1.94;
const THROW = 0.455;
const TILT = 0.052;
const FLOOR = -0.024;

function leaf(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const steps = 42;
  // Three sections from the ground arris, through the bevel, to the back of the blade.
  // Limit each strip to the hidden part of the assembly beneath the dial.
  for (let i = 0; i <= steps; i++) {
    const x = THREE.MathUtils.lerp(-0.175, 0.252, i / steps);
    const y = OFFSET + CURVE * x * x;
    const h = FLOOR + x * TILT;
    pos.push(x, h - 0.0011, -y, x, h, -y - 0.0026, x, h, -0.278);
    if (!i) continue;
    const k = 3 * (i - 1);
    for (const j of [k, k + 1]) idx.push(j, j + 3, j + 4, j, j + 4, j + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function oxide(glint: THREE.Node<'color'>): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.8 });
  const x = positionGeometry.x;
  const y = positionGeometry.z.negate();
  // Brush the leaves before mounting them. Both the grain and burnished edge travel with the part.
  const inset = y.sub(OFFSET).sub(x.pow2().mul(CURVE));
  const edge = smoothstep(0.0034, 0.001, inset);
  const turned = texture(tableTextures().tempered, vec2(x, inset).mul(vec2(3.2, 6))).r.sub(0.382);
  const lap = exp(inset.max(0).mul(-36));
  const plate = mix(color('#141B29'), color('#4F647E'), lap).mul(turned.mul(3.65).add(0.96));
  const surface = mix(plate, color('#9AAAB5'), edge.mul(0.54));
  m.colorNode = surface;
  const overhead = smoothstep(0.92, 0.994, normalViewGeometry.dot(positionViewDirection));
  m.roughnessNode = float(0.47).sub(turned.mul(1.7)).sub(lap.mul(0.19)).add(overhead.mul(0.33)).clamp(0.19, 0.74);
  m.emissiveNode = surface.mul(0.19).add(glint.mul(edge.mul(0.72).add(lap.mul(0.036))));
  m.name = 'iris:blued-steel';
  return studio(m, 0.91);
}

export class Iris {
  private readonly glint = uniform(new THREE.Color(0));
  private readonly blades = new THREE.InstancedMesh(leaf(), oxide(this.glint), N);
  private readonly stock = new THREE.Matrix4();
  private readonly tint = uniform(new THREE.Color());
  private readonly light = uniform(0);
  private readonly closure = uniform(1);
  private aperture = -1;
  private lift = 0;

  constructor(parent: THREE.Object3D) {
    this.blades.name = 'iris-blades';
    this.blades.matrixAutoUpdate = false;
    this.blades.receiveShadow = true;
    this.drive(0);
    this.blades.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.62);

    // Shallow convex front element. Its edge closes the underside of the shutter chamber.
    const element = new THREE.Mesh(new THREE.SphereGeometry(BORE + 0.026, 48, 6, 0, Math.PI * 2, 0, Math.PI / 2)
      .scale(1, 0.046, 1).translate(0, -0.051, 0), this.objective());
    element.name = 'iris-objective';
    parent.add(element, this.blades);
  }

  /** Ray through the coated front element. The mounting ring, scale, gear and
   * emitter lie at successively greater depths. The reflections stay on the
   * curved cover as the eye moves past the deeper engravings. */
  private objective(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial();
    const p = positionGeometry.xz;
    const eye = cameraPosition.sub(positionWorld).normalize();
    const ray = refract(eye.negate(), normalWorld, 1 / 1.52);
    const slope = ray.xz.div(ray.y.negate().max(0.28));
    const at = (depth: number) => p.add(slope.mul(depth));
    const edge = (r: THREE.Node<'float'>, centre: number, width: number) => aaLine(abs(r.sub(centre)), width);
    const footprint = pixelFootprint();
    const gold = color('#D9A15B');

    const barrel = at(0.006);
    const r = length(barrel);
    const scale = at(0.019);
    const rs = length(scale);
    const theta = atan(scale.y, scale.x.add(1e-6));
    const a = theta.mul(24 / (2 * Math.PI));
    const tick = abs(a.sub(a.round())).mul(0.017);
    const long = smoothstep(0.93, 1, cos(theta.mul(4)));
    const graduation = aaLine(tick, 0.00155).mul(smoothstep(0.063, 0.065, rs))
      .mul(smoothstep(0.071, 0.069, rs.sub(long.mul(0.004)))).mul(detailFade(footprint, 57));
    const inner = length(at(0.026));
    const rules = edge(r, 0.111, 0.0014).add(edge(r, 0.099, 0.0013)).mul(0.26)
      .add(edge(rs, 0.064, 0.0018).mul(0.66)).add(edge(inner, 0.046, 0.0014).mul(0.47));
    const shade = exp(rs.sub(0.087).mul(71).pow2().negate()).mul(0.37)
      .add(exp(inner.sub(0.051).mul(152).pow2().negate()).mul(0.27));
    const cell = color('#443B52').mul(shade).add(color('#090B13'))
      .add(gold.mul(rules.mul(0.34).add(graduation.mul(0.84))));

    // Milled rim, 36 notches. Fade the scallops below two pixels per tooth.
    const hub = at(0.034);
    const h = length(hub);
    const phi = atan(hub.y, hub.x.add(1e-6));
    const knurl = cos(phi.mul(36)).mul(detailFade(footprint, 179));
    const shoulder = smoothstep(-0.4, 0.42, knurl);
    const teeth = smoothstep(0.031, 0.03, h.sub(shoulder.mul(0.0032))).mul(smoothstep(0.021, 0.022, h));
    const roll = cos(phi.add(1.81)).mul(0.38).add(0.5);
    const cut = smoothstep(0.026, 0.029, h).mul(knurl);
    const brass = teeth.mul(roll.add(cut.mul(0.34))).add(edge(h, 0.023, 0.0016).mul(0.83));
    // The recess behind the retaining ring is seen only on its far side.
    const bottom = length(at(0.045));
    const rear = smoothstep(0.032, 0.03, bottom).mul(smoothstep(0.019, 0.02, bottom));
    const wall = rear.mul(roll.oneMinus().mul(0.39).add(0.18)).mul(shoulder.mul(0.75).add(0.25));
    const housing = cell.add(gold.mul(brass.add(wall.mul(teeth.oneMinus()))))
      .add(gold.mul(edge(bottom, 0.019, 0.0016)).mul(0.31));

    // Two faint highlights in the anti-reflection coating. Restrict glare
    // analytically so looking straight down never burns out the opening.
    const arc = exp(r.sub(0.097).mul(187).pow2().negate()).mul(smoothstep(0.103, 0.098, r));
    const axis = barrel.add(eye.xz.mul(0.053));
    const blue = exp(length(axis.add(vec2(0.072, 0.052))).mul(31).pow2().negate());
    const violet = exp(length(axis.sub(vec2(0.065, 0.079))).mul(29).pow2().negate());
    const coat = color('#6AE4FF').mul(blue).add(color('#B67AFF').mul(violet))
      .mul(arc.mul(1.39).add(0.054));
    const pin = length(at(0.048));
    const white = exp(pin.mul(331).pow2().negate());
    const flare = exp(pin.mul(-218)).mul(2.14).add(exp(h.mul(-77)).mul(0.191))
      .add(edge(inner, 0.042, 0.0018).mul(0.036));
    const lamp = this.tint.mul(flare).add(color('#FFF2C9').mul(white.mul(1.87)));
    // As the leaves nearly meet, the hot spot scatters at the aperture itself.
    // Project that point onto the cover along the eye ray, not the refracted ray.
    const stop = length(p.add(eye.xz.mul(float(FLOOR).sub(positionGeometry.y).div(eye.y.max(0.08)))));
    const spot = exp(stop.mul(86).pow2().negate());
    const glow = this.tint.mul(spot.mul(2.4).add(0.31)).add(color('#FFF2C9').mul(spot.pow2()));
    m.colorNode = mix(housing.add(coat).add(lamp.mul(this.light)), glow.mul(this.light), this.closure);
    m.name = 'iris:objective';
    return m;
  }

  private drive(open: number): void {
    if (open === this.aperture) return;
    this.aperture = open;
    const angle = open * THROW;
    for (let i = 0; i < N; i++) {
      const a = i * 2 * Math.PI / N;
      const rot = a - angle;
      // T(pin) · R(-angle) · T(-pin), expressed directly in the horizontal plane.
      this.stock.makeRotationY(rot).setPosition(
        PIN * (Math.cos(a) - Math.cos(rot)), 0, PIN * (Math.sin(rot) - Math.sin(a)),
      );
      this.blades.setMatrixAt(i, this.stock);
    }
    this.blades.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, height: number, spin: number, still: boolean, color: THREE.Color, intensity: number): void {
    const target = Math.max(THREE.MathUtils.smoothstep(height, 0.003, 0.077), Math.min(1, Math.abs(spin) * 0.38));
    this.lift = still ? 0 : THREE.MathUtils.damp(this.lift, target, target > this.lift ? 27 : 14, dt);
    if (Math.abs(this.lift - target) < 0.0001) this.lift = still ? 0 : target;
    this.drive(this.lift);
    this.tint.value.copy(color);
    this.light.value = Math.max(0, Math.min(5, intensity)) * (0.67 + 0.33 * this.lift);
    this.glint.value.copy(color).multiplyScalar(Math.min(1.45, this.light.value) * this.lift);
    this.closure.value = 1 - THREE.MathUtils.smoothstep(this.lift, 0, 0.34);
  }
}
