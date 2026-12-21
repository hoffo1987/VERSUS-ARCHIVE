import * as THREE from 'three/webgpu';
import { abs, dot, length, mix, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { SHOT_TIME } from './blocking';
import { profileMap, throatMap } from './atlas';
import { neutralSkull } from './cranium';
import type { FxScope } from '../../VFXManager';

// Rasterize the underside in head space, once per expression. R is the
// neutral surface, G/B/A the open mouth, clenched jaw and upward cry.
// The closest point to the throat wins when a triangle doubles back.
const pitch = 144, width = 0.24, span = 0.174, centre = 0.018;
let heights: Uint8Array | undefined;

function jawFloor(skull: THREE.BufferGeometry) {
  const values = new Uint8Array(pitch * pitch * 4);
  const triangles = skull.index!.array;
  const poses = skull.morphAttributes.position!;
  const scale = pitch / width, mid = (pitch - 1) * 0.5;
  [skull.attributes.position, poses[0], poses[3], poses[5]].forEach((p, channel) => {
    for (let k = 0; k < triangles.length; k += 3) {
      const i = triangles[k], j = triangles[k + 1], third = triangles[k + 2];
      const a = -p.getY(i), b = -p.getY(j), c = -p.getY(third);
      if (Math.max(a, b, c) < 0.025) continue;
      const x = p.getX(i) * scale + mid, y = (p.getZ(i) - centre) * scale + mid;
      const u = (p.getX(j) - p.getX(i)) * scale, v = (p.getZ(j) - p.getZ(i)) * scale;
      const s = (p.getX(third) - p.getX(i)) * scale, t = (p.getZ(third) - p.getZ(i)) * scale;
      const det = u * t - s * v;
      if (Math.abs(det) < 1e-8) continue;
      const x0 = Math.max(0, Math.ceil(x + Math.min(u, s, 0))), x1 = Math.min(pitch - 1, Math.floor(x + Math.max(u, s, 0)));
      const y0 = Math.max(0, Math.ceil(y + Math.min(v, t, 0))), y1 = Math.min(pitch - 1, Math.floor(y + Math.max(v, t, 0)));
      for (let row = y0; row <= y1; row++) {
        for (let col = x0; col <= x1; col++) {
          const m = ((col - x) * t - (row - y) * s) / det;
          const n = ((row - y) * u - (col - x) * v) / det;
          if (m < -1e-6 || n < -1e-6 || m + n > 1.000001) continue;
          const spot = (row * pitch + col) * 4 + channel;
          const below = a + (b - a) * m + (c - a) * n;
          values[spot] = Math.max(values[spot], Math.round(below * 255 / span));
        }
      }
    }
  });
  return values;
}

/** Signed distance down from the animated jaw, in metres in the head frame. */
export function chinGap(fx: FxScope, place: THREE.Node<'vec3'>, expression: THREE.Node<'vec3'>) {
  heights ??= jawFloor(neutralSkull);
  const atlas = fx.track(new THREE.DataTexture(heights, pitch, pitch));
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  const st = place.xz.sub(vec2(0, centre)).div(width).add(0.5);
  const depths = texture(atlas, st);
  const below = depths.r.add(dot(depths.gba.sub(depths.r), expression));
  return place.y.negate().sub(below.mul(span));
}

// Sample one continuous patch of skin in the head joint's frame. Both
// the deforming jaw and the upper neck can meet below the mastoid.
// Let the beard fall away above the collar and carry the same shadow
// through the join as the actor turns his head.
export function neckSkin(place: THREE.Node<'vec3'>, heat: THREE.Node<'float'>, clock: THREE.Node<'float'>) {
  const lateral = abs(place.x);
  const x = place.z.mul(-3.53).add(0.648).add(place.y.add(0.075).mul(0.48));
  const y = place.y.add(0.046).mul(2.837).add(0.439).sub(place.z.mul(0.31));
  // Turn back into the same patch of skin behind the ear to keep
  // the strands and the collar clear of the stretched projection.
  const side = x.min(0.799).sub(x.sub(0.799).max(0).mul(0.579));
  const coords = vec2(side.max(0.256), y.min(0.422));
  const skinSide = texture(profileMap, coords).rgb;
  // Roll the projection under the jaw. When the muscles tense the
  // profile becomes almost parallel to the plane of the throat.
  const roll = smoothstep(0.086, 0.044, lateral).mul(smoothstep(-0.006, 0.032, place.z))
    .mul(smoothstep(-0.052, -0.101, place.y));
  const larynx = vec2(place.x.mul(4.24).add(0.5),
    place.y.add(0.125).mul(4.79).add(0.638).add(place.z.mul(0.56)));
  const throat = texture(throatMap, larynx).rgb.mul(vec3(0.881, 0.862, 0.822));
  const skin = mix(skinSide, throat, roll.mul(1.724).min(1));
  const drop = smoothstep(-0.027, -0.084, place.y);
  const jawLine = place.z.sub(drop.mul(0.037)).sub(0.017);
  const zone = smoothstep(0.001, 0.037, lateral).mul(smoothstep(-0.124, -0.056, place.z))
    .mul(smoothstep(0.047, 0.006, jawLine)).mul(smoothstep(-0.024, -0.049, place.y))
    .mul(smoothstep(-0.17, -0.117, place.y));
  const occlusion = smoothstep(-0.035, -0.133, place.y).mul(0.67).add(0.348);
  const ear = length(vec2(place.z.sub(0.008).mul(35), place.y.add(0.027).mul(27)));
  const contact = smoothstep(0.059, 1.07, ear).mul(0.782).add(0.211);
  const tone = skin.mul(vec3(0.921, 1.19, 1.516)).add(vec3(0.016, 0.012, 0.009));
  const key = vec3(1.03, 0.998, 0.956).mul(heat.mul(0.194).add(0.836)).mul(occlusion).mul(contact);
  const shade = smoothstep(0.011, 0.061, lateral).mul(0.4494).add(0.5506);
  const dew = throat.r.sub(0.249).max(0).mul(roll).mul(0.306);
  const light = tone.mul(key).mul(1.396).mul(shade).add(vec3(0.014, 0.009, 0.006).mul(contact));
  const lit = light.mul(roll.mul(0.116).add(1)).add(vec3(0.312, 0.203, 0.131).mul(dew));
  // Blue daylight fills the shadow cast by the jaw. As the palms
  // flare above the head the lower hemisphere retains the street's
  // warmer bounce. Use the same light on both sides of the seam.
  const blue = smoothstep(SHOT_TIME.EYES - 0.53, SHOT_TIME.EYES, clock)
    .mul(smoothstep(SHOT_TIME.OPEN + 0.368, SHOT_TIME.OPEN, clock));
  const take = smoothstep(SHOT_TIME.WEIGHT - 0.459, SHOT_TIME.WEIGHT, clock)
    .mul(smoothstep(SHOT_TIME.RELEASE + 1.86, SHOT_TIME.RELEASE, clock).mul(0.466).add(0.534));
  const gain = mix(vec3(1), vec3(0.568, 0.645, 0.881), blue)
    .mul(mix(vec3(1), vec3(0.651, 0.753, 0.939), take));
  const sky = vec3(0.003, 0.0071, 0.014).mul(blue.add(take.mul(0.33)));
  const fill = (colour: THREE.Node<'vec3'>, amount: THREE.Node<'float'>) =>
    mix(colour, colour.mul(gain).add(sky), amount);
  return { lit, zone: zone.mul(1.13).min(1), fill };
}
