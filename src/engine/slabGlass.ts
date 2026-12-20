import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, cameraProjectionMatrix, dot, exp, float, length, materialEnvIntensity, max, mix, modelViewMatrix,
  normalLocal, normalView, positionLocal, positionView, positionViewDirection, reflect, refract, smoothstep, step,
  texture, uniform, vec2, vec3, vec4,
  viewportSharedTexture,
} from 'three/tsl';
import { crisp } from './detail';
import { detailFade, pixelFootprint } from './materials';
import { GLASS_BEVEL, GLASS_THICKNESS, GLASS_Z, H, LAYER_Z, W } from './slabParts';
import { ENV_INTENSITY } from './studio';
import type { Rarity } from '../config/rarity';
import { EDITION } from './slabDesign';
import { tableWear, WEAR_TILE } from './tableGraphics';

export const GLASS_IOR = 1.52;
const DISPERSION = 0.006;
const AIR_GAP = GLASS_Z - GLASS_BEVEL - LAYER_Z;

/** Strip lights on the inspection rig. Their reflection depends on the ray,
 * not the screen position: the highlight travels at twice the angle of a turn.
 * The broad soft box and its thin return have different colour temperatures.
 * Suppress the central glare rather than making the entire crystal matt. */
export function crystalCoating(rarity: Rarity, held: THREE.Node<'float'>, haze: THREE.Node<'float'>) {
  const tint = uniform(new THREE.Color(EDITION[rarity].edge));
  const edge = float(1).sub(smoothstep(0.974, 0.998, abs(normalLocal.z)));
  const ray = reflect(positionViewDirection.negate(), normalView);
  const incidence = abs(dot(positionViewDirection, normalView)).clamp(0, 1);
  const grazing = float(1).sub(incidence).pow(3.2);
  const axis = dot(ray.xy, vec2(0.86, 0.51));
  const blur = float(1).add(haze.mul(0.9));
  const strip = (at: number, width: number) => float(1).sub(smoothstep(
    float(width * 0.24), blur.mul(width), abs(axis.sub(at)),
  ));
  const box = strip(0.215, 0.061).mul(0.036).add(strip(0.161, 0.0065).mul(0.019));
  const bounce = strip(-0.219, 0.031).mul(0.032).add(strip(-0.178, 0.0045).mul(0.014));
  const q = abs(positionLocal.xy.div(vec2(W - 0.1, H - 0.1)));
  const border = smoothstep(0.22, 0.5, max(q.x, q.y));
  const boxes = mix(tint, vec3(1), 0.6).mul(box).add(vec3(0.77, 0.87, 1).mul(bounce));
  const room = max(materialEnvIntensity.div(ENV_INTENSITY).clamp(0, 1), held);
  const face = boxes.mul(border.mul(0.92).add(0.08)).mul(smoothstep(0.55, 0.96, ray.z)).div(blur);
  // Polished girdle and the shallower facet return different bands of the
  // environment. This also gives the non-refracting WebGL path a cut edge.
  const sky = smoothstep(-0.76, 0.65, ray.y.add(ray.x.mul(0.43)));
  const rim = tint.mul(edge).mul(sky.mul(0.17).add(0.025)).mul(grazing.add(0.7));
  const ceiling = mix(float(0.03).add(grazing.mul(0.47)).add(border.mul(0.045)), float(1.14), edge);
  return { edge, tint, ceiling, reflected: face.add(rim).mul(room) };
}

let transmitted: THREE.Node<'vec3'> | null = null;

/** A single viewport copy for all crystals. Only the polished edge reads it. */
export function crystalTransmission(): THREE.Node<'vec3'> {
  if (transmitted) return transmitted;
  const z = modelViewMatrix.mul(vec4(0, 0, 1, 0)).xyz;
  const scale = length(z).max(1e-6);
  const axis = z.div(scale);
  const depth = positionLocal.z.add(GLASS_BEVEL).clamp(0, GLASS_THICKNESS);
  const incident = positionViewDirection.negate();

  const trace = (ior: number) => {
    // Air to the curved entry facet, then across the flat back into the gap above the print.
    const inside = refract(incident, normalView, 1 / ior);
    const inward = dot(inside, axis).negate();
    const path = depth.div(inward.max(0.25));
    const outside = refract(inside, axis, ior);
    const exit = dot(outside, axis).negate().clamp(0, 1);
    // No transmitted light at total internal reflection (refract returns zero), or on a ray
    // leaving through the side. Limit screen-space travel as the exit ray goes grazing.
    const pass = step(0, inward).mul(smoothstep(0, 0.22, exit));
    const delta = inside.mul(path).add(outside.mul(AIR_GAP).div(exit.max(0.18)));
    const clip = cameraProjectionMatrix.mul(vec4(positionView.add(delta.mul(scale)), 1));
    const uv = clip.xy.div(clip.w.max(1e-6)).mul(vec2(0.5, -0.5)).add(0.5).clamp(0.0005, 0.9995);
    return { uv, path, pass };
  };

  const r = trace(GLASS_IOR - DISPERSION);
  const g = trace(GLASS_IOR);
  const b = trace(GLASS_IOR + DISPERSION);
  // Explicit LOD inside the edge branch. Keep the viewport node itself shared across material builds.
  const green = viewportSharedTexture(g.uv, float(0));
  const frame = green.value;
  frame.minFilter = frame.magFilter = THREE.LinearFilter;
  transmitted = Fn(() => {
    const light = vec3(0).toVar();
    If(abs(normalLocal.z).lessThan(0.995), () => {
      const rgb = vec3(texture(frame, r.uv).level(float(0)).r, green.g, texture(frame, b.uv).level(float(0)).b);
      // Beer–Lambert optical depth per pane thickness. The tint stays put when the slab is enlarged.
      const distance = vec3(r.path, g.path, b.path).div(GLASS_THICKNESS);
      const absorb = exp(distance.mul(vec3(-0.16, -0.05, -0.12)));
      light.assign(rgb.mul(absorb).mul(vec3(r.pass, g.pass, b.pass)));
    });
    return light;
  })();
  return transmitted;
}

/** One local patch of the shared wear map per serial. The offset is a uniform, so all panes share a program. */
export function crystalWear(serial: number) {
  const offset = uniform(new THREE.Vector2((serial * 0.754877666) % 1, (serial * 0.569840296) % 1));
  const wear = crisp(texture(tableWear(), positionLocal.xy.div(WEAR_TILE).add(offset)));
  const fp = pixelFootprint(positionLocal);
  return {
    smudge: smoothstep(0.02, 0.38, wear.r).mul(detailFade(fp, 75)).mul(0.43),
    scratches: smoothstep(0.08, 0.65, wear.g).mul(detailFade(fp, 160)).mul(0.4),
    dust: smoothstep(0.12, 0.8, wear.b).mul(detailFade(fp, 200)).mul(0.18),
  };
}
