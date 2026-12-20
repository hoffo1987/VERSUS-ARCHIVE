import * as THREE from 'three/webgpu';
import { loadPortraitImage } from '../../../engine/portraitImage';
import { DEVICE } from '../../../engine/device';
import { noiseTexture } from '../../../engine/noise';

// The same lazy asset set also services the front/back cameras and cornea.
// Preserve the full night mosaic on desktop. Use smaller maps on phones
// to limit the working set, including mipmaps, across repeat visits.
async function fitDevice(map: THREE.Texture, planet = false) {
  const full = map.image;
  if (!DEVICE.handheld || typeof ImageBitmap === 'undefined' || !(full instanceof ImageBitmap)) return;
  const width = planet ? 2048 : full.width === full.height ? 768 : 1152;
  if (full.width <= width) return;
  const resized = await createImageBitmap(full, {
    resizeWidth: width, resizeHeight: Math.round(width * full.height / full.width), resizeQuality: 'high',
    premultiplyAlpha: 'none', colorSpaceConversion: 'none',
  }).catch(() => null);
  if (!resized) return;
  map.image = resized;
  full.close();
}

function colourMap(name: string, repeat = false) {
  return loadPortraitImage(`/assets/textures/${name}.webp`).then(async (map) => {
    await fitDevice(map);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  }).catch(() => noiseTexture());
}

// Shared, mipmapped material maps in this character's lazy-loaded scene.
export const [
  planetMap, west, faceMap, twill, district, irisMap, tailoring, hands, effortMap, bracer,
  calmMap, filaments, cyclone, sash, bootMap, tensionMap, shoutMap, collarMap, velvet, fronts, tarmac, weft, profileMap, dictionMap,
  crownMap, hairlineMap, lockMap, corneaMap,
] = await Promise.all([
  loadPortraitImage('/assets/textures/incursion.webp').then(async (map) => {
    await fitDevice(map, true);
    map.wrapS = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }).catch(() => noiseTexture()),
  colourMap('incursion-west'), colourMap('incursion-face'), colourMap('incursion-twill', true),
  colourMap('incursion-district'), colourMap('incursion-iris'), colourMap('incursion-tailoring'),
  colourMap('incursion-hands'), colourMap('incursion-effort'), colourMap('incursion-bracer'),
  colourMap('incursion-calm'), colourMap('incursion-filaments'), colourMap('incursion-cyclone'),
  colourMap('incursion-sash'), colourMap('incursion-boot'),
  colourMap('incursion-tension'), colourMap('incursion-shout'), colourMap('incursion-collar'),
  colourMap('incursion-velvet', true), colourMap('incursion-fronts'), colourMap('incursion-tarmac', true),
  colourMap('incursion-weft'), colourMap('incursion-profile'), colourMap('incursion-diction'),
  colourMap('incursion-crown'), colourMap('incursion-hairline'), colourMap('incursion-lock'), colourMap('incursion-cornea'),
]);
filaments.wrapS = filaments.wrapT = THREE.MirroredRepeatWrapping;
fronts.wrapS = fronts.wrapT = THREE.MirroredRepeatWrapping;
tarmac.anisotropy = 8;
