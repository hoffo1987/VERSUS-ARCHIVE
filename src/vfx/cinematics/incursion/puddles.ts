import * as THREE from 'three/webgpu';
import { abs, dot, normalWorld, pass, uniform, vec3 } from 'three/tsl';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

export const GROUND = -1.85;
export type Puddles = ReturnType<typeof createPuddles>;
export type Reflect = Puddles['reflect'];

// Share the animated geometry, including the moving hem. The projected
// footprint of the actor in the film of water is only a few pixels high
// in the wide shot. A small offscreen pass supplies coverage and colour
// to the same rippled surface that reflects the sun.
export function createPuddles(fx: FxScope, street: THREE.Group) {
  const lamp = uniform(new THREE.Vector4());
  const clock = uniform(0);
  const stage = new THREE.Scene();
  stage.background = new THREE.Color(0);
  const mirror = fx.track(pass(stage, fx.camera, {
    samples: 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  }).setResolutionScale(0.4));
  const sources: { source: THREE.Mesh; image: THREE.Mesh; shadow?: THREE.Mesh }[] = [];
  const light = abs(dot(normalWorld, vec3(-0.56, 0.28, 0.78)));
  function ink(tone: THREE.Node<'vec3'>) {
    const mat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
    mat.colorNode = tone;
    return mat;
  }
  const leather = ink(vec3(1, light.mul(0.34).add(light.pow(9).mul(0.16)), 0));
  const velvet = ink(vec3(1, light.mul(0.53).add(light.pow(9).mul(0.31)), 0));
  const lens = abs(dot(normalWorld, vec3(0.82, -0.46, 0.339))).min(1);
  const water = ink(vec3(0.18, light.pow(13).mul(1.047).add(lens.pow(24).mul(1.159)).add(0.156), 0));
  const shade = fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, fog: false,
    forceSinglePass: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  }));
  shade.colorNode = vec3(0, 0, 1);
  function reflect(source: THREE.Mesh, fabric: 'velvet' | 'water' | 'leather' = 'leather') {
    const image = new THREE.Mesh(source.geometry, { velvet, water, leather }[fabric]);
    image.matrixAutoUpdate = image.matrixWorldAutoUpdate = false;
    image.frustumCulled = false;
    stage.add(image);
    if (fabric === 'water') {
      sources.push({ source, image });
      return;
    }
    const shadow = new THREE.Mesh(source.geometry, shade);
    shadow.matrixAutoUpdate = shadow.matrixWorldAutoUpdate = false;
    shadow.frustumCulled = false;
    stage.add(shadow);
    sources.push({ source, image, shadow });
  }
  const flip = new THREE.Matrix4().makeScale(1, -1, 1);
  const projection = new THREE.Matrix4();
  function update(time: number) {
    const active = time >= SHOT_TIME.BOOTS && time < SHOT_TIME.REVERSE
      || time >= SHOT_TIME.OPEN && time < SHOT_TIME.PINCH;
    clock.value = time;
    stage.visible = active;
    if (!active) return;
    street.updateWorldMatrix(true, false);
    const m = street.matrixWorld.elements;
    const floor = m[13] + m[5] * GROUND;
    flip.elements[13] = 2 * floor;
    // In the same pass, project the low key towards the camera. Max
    // blending keeps the channel independent of overlapping cloth folds.
    projection.set(
      1, -0.261, 0, 0.261 * floor,
      0, 0.001, 0, 0.999 * floor,
      0, 1.516, 1, -1.516 * floor,
      0, 0, 0, 1,
    );
    for (const { source, image, shadow } of sources) {
      image.visible = source.visible;
      if (shadow) shadow.visible = source.visible;
      if (!image.visible) continue;
      source.updateWorldMatrix(true, false);
      image.matrixWorld.multiplyMatrices(flip, source.matrixWorld);
      shadow?.matrixWorld.multiplyMatrices(projection, source.matrixWorld);
    }
  }
  return { lamp, clock, reflect, update, map: mirror.getTextureNode() };
}
