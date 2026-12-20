import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, cos, dot, float, fract, length, luminance, max, min, mix, modelPosition, modelWorldMatrixInverse, normalize,
  positionLocal, renderGroup, smoothstep, sqrt, step, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { aaLine, detailFade, getSurfaceDetail } from './materials';
import { WINDOW } from './slabParts';

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

/** A different screen is cut into the paper for each medium. Distances are
 * measured on the print, so dots stay circular and the tracks turn at 45°.
 * The choice is uniform across a draw. No extra texture or shader permutation. */
export function stockScreen(medium: string | undefined, at: V2, faceDistance: F, footprint: F): F {
  const kind = uniform(medium === 'anime' ? 1 : medium === 'game' ? 2 : 0);
  const size = vec2(WINDOW.w, WINDOW.h);
  const p = at.mul(size);
  const fade = detailFade(footprint, 50);
  return Fn(() => {
    const ink = float(0).toVar();
    If(kind.equal(1), () => {
      // Staggered fans. The arc closer to the viewer covers the base of
      // the fan above it. Five concentric strokes in each scallop.
      const q = p.mul(vec2(6, 24));
      const x = abs(fract(q.x.add(q.y.floor().mul(0.5))).sub(0.5));
      const y = fract(q.y).mul(0.25);
      const lower = length(vec2(float(0.5).sub(x), y.add(0.25)));
      const radius = mix(length(vec2(x, y)), lower, step(lower, 0.5));
      const stroke = aaLine(abs(fract(radius.mul(10).add(0.58)).sub(0.5)), 0.16);
      ink.assign(stroke.mul(smoothstep(0.16, 0.52, faceDistance)).mul(0.038));
    }).ElseIf(kind.equal(2), () => {
      // Four pairs of circuit traces leading to open solder pads. The
      // negative space between the terminals leaves the sides of the head clear.
      const q = float(0.5).sub(abs(at.sub(0.5))).mul(size);
      const rail = min(min(q.x, q.y), q.x.add(q.y).sub(0.11).mul(0.5));
      const index = rail.sub(0.039).div(0.023).add(0.5).floor().clamp(0, 3);
      const d = rail.sub(index.mul(0.023).add(0.039));
      const end = max(q.x, q.y).sub(0.345).add(index.mul(0.033));
      const trace = aaLine(abs(d), 0.0026).mul(step(end, -0.007));
      const pad = aaLine(abs(length(vec2(d, end)).sub(0.0065)), 0.0028);
      ink.assign(max(trace, pad).mul(0.15));
    }).Else(() => {
      // Tilt the comic screen away from the straight edges of the print.
      const grid = vec2(dot(p, vec2(0.866, 0.5)), dot(p, vec2(-0.5, 0.866))).mul(34);
      const d = length(fract(grid).sub(0.5));
      const r = smoothstep(0.08, 0.82, faceDistance).mul(0.32).add(0.045);
      const aa = footprint.mul(19).max(0.025);
      ink.assign(float(1).sub(smoothstep(r.sub(aa), r.add(aa), d)).mul(0.081));
    });
    return ink.mul(fade);
  })() as F;
}

/** Live positions of the vault fixtures. These lamps are parented directly to the scene or an identity group. */
const lamp = () => uniform(new THREE.Vector3()).setGroup(renderGroup);
const key = lamp(), left = lamp(), right = lamp(), fill = lamp();
export function setPrintLights(spot: THREE.SpotLight, sides: [THREE.SpotLight, THREE.SpotLight], front: THREE.DirectionalLight): void {
  key.value = spot.position;
  left.value = sides[0].position;
  right.value = sides[1].position;
  fill.value = front.position;
}

/**
 * Dominant light in the print's own axes. Use the side spot over each dock and the front fill as the
 * pedestal spot grazes an upright print. As the slab is picked up, hand over to its actual inspection
 * light (xyz, pickup progress in w). All four vertices see the same direction from the window centre.
 */
export function printLight(inspection: THREE.Node<'vec4'>): V3 {
  const x = modelPosition.x;
  const side = mix(left, right, step(0, x));
  const overhead = mix(key, side, smoothstep(1.7, 3.8, abs(x)));
  const local = (p: V3, w = 1) => normalize(modelWorldMatrixInverse.mul(vec4(p, w)).xyz);
  const main = local(overhead);
  const room = mix(local(fill, 0), main, smoothstep(-0.2, 0.62, main.z).mul(0.7).add(0.3));
  const held = local(mix(overhead, inspection.xyz, step(0.0001, inspection.w)));
  return varying(normalize(mix(room, held, inspection.w))) as V3;
}

/** Direction from a receiver to the raised print along the light ray, in window UV. */
export function shadowOffset(light: V3, depth: number): V2 {
  return light.xy.mul(depth).div(max(light.z, 0.38)).clamp(-0.076, 0.076).div(vec2(WINDOW.w, WINDOW.h));
}

/**
 * Two levels of finish on the same ink. Keep a satin face inside the measured face ellipse. Outside,
 * the raised, light-catching parts of the drawing take a thicker coat. These are continuous masks
 * inferred from the height and ink, so they also work on helmets, unframed art and non-human subjects.
 */
export function printFinish(
  ink: V3, relief: V3, cutout: F, faceDelta: V2, faceSize: number, footprint: F, depthReady: F,
) {
  const radius = length(faceDelta.mul(vec2(0.9, 1))).div(uniform(Math.max(faceSize, 0.001)));
  const face = float(1).sub(smoothstep(0.32, 0.68, radius)).mul(uniform(faceSize > 0 ? 1 : 0));
  const raised = smoothstep(0.22, 0.93, relief.b);
  const n = relief.rg.mul(2).sub(1);
  const slope = smoothstep(0.035, 0.48, length(n));
  const tone = luminance(ink);
  const enamel = smoothstep(0.07, 0.78, tone);
  const macro = detailFade(footprint, 57);
  const coat = raised.mul(0.37).add(slope.mul(0.32)).add(enamel.mul(0.48)).min(1)
    .mul(float(1).sub(face.mul(0.9))).mul(cutout).mul(depthReady);
  // A soft normal on skin, a crisper bevel on the raised printing. The broad relief survives minification.
  const gain = float(1.18).add(coat.mul(0.36)).sub(face.mul(0.26));
  let xy = n.mul(gain);
  if (getSurfaceDetail() === 'full') {
    // Fine printed strokes too small for the half-resolution height field. Reconstruct the
    // slope of a 55 µm ink layer in the plane of the print. Limit it at parallax discontinuities.
    const dx = positionLocal.xy.dFdx();
    const dy = positionLocal.xy.dFdy();
    const det = dx.x.mul(dy.y).sub(dx.y.mul(dy.x));
    const slopeX = dy.y.mul(tone.dFdx()).sub(dx.y.mul(tone.dFdy()));
    const slopeY = dx.x.mul(tone.dFdy()).sub(dy.x.mul(tone.dFdx()));
    const bevel = vec2(slopeX, slopeY).mul(det.sign().mul(0.00055).div(abs(det).max(1e-8))).clamp(-0.15, 0.15);
    xy = xy.sub(bevel.mul(coat).mul(macro));
  }
  const normal = normalize(vec3(xy, sqrt(max(float(1).sub(dot(xy, xy)), 0.08))));
  const polish = coat.mul(macro.mul(0.72).add(0.28));
  const roughness = mix(float(0.76), float(0.64), cutout).sub(polish.mul(0.35));
  return { normal, polish, roughness, macro };
}

/**
 * Three wavelength approximation to interference in the embossed clear film. Snell's law inside the
 * film gives the round-trip optical path 2 d sqrt(n² - sin²(theta)). Thickness follows the plate and
 * its relief; only the view and light move. Keep a neutral reflection between the spectral peaks.
 */
export function foilSpectrum(eye: V3, light: V3, normal: V3, thickness: F) {
  const h = eye.add(light);
  const bisector = h.div(length(h).max(0.001));
  const cosine = dot(normal, bisector).clamp(0, 1);
  const path = thickness.mul(2).mul(sqrt(cosine.mul(cosine).add(1.46 ** 2 - 1)));
  const phase = vec3(2 * Math.PI / 640, 2 * Math.PI / 540, 2 * Math.PI / 455).mul(path);
  const film = cos(phase).mul(0.55).add(0.82);
  const highlight = cosine.pow(28).mul(smoothstep(0, 0.48, dot(normal, light)));
  return { film, highlight };
}
