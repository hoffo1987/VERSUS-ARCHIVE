import * as THREE from 'three/webgpu';
import { loadPortraitImage } from '../../../engine/portraitImage';
import { DEVICE } from '../../../engine/device';
import { noiseTexture } from '../../../engine/noise';

// Decode the smaller assets directly on phones. If a scaled map is
// unavailable, downsize just that file from the full-size set.
async function image(name: string) {
  const full = `/assets/textures/${name}.webp`;
  if (!DEVICE.handheld) return loadPortraitImage(full);
  try {
    return await loadPortraitImage(`/assets/textures/sd/${name}.webp`);
  } catch {
    const map = await loadPortraitImage(full);
    await fitDevice(map, name === 'incursion');
    return map;
  }
}

async function fitDevice(map: THREE.Texture, planet = false) {
  const full = map.image;
  if (!DEVICE.handheld || typeof ImageBitmap === 'undefined' || !(full instanceof ImageBitmap)) return;
  const limit = planet ? 2048 : full.width === full.height ? 768 : 1152;
  const scale = limit / Math.max(full.width, full.height);
  if (scale >= 1) return;
  const resized = await createImageBitmap(full, {
    resizeWidth: Math.round(full.width * scale), resizeHeight: Math.round(full.height * scale), resizeQuality: 'high',
    premultiplyAlpha: 'none', colorSpaceConversion: 'none',
  }).catch(() => null);
  if (!resized) return;
  map.image = resized;
  full.close();
}

function colourMap(name: string, repeat = false) {
  return image(name).then((map) => {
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
  crownMap, hairlineMap, lockMap, corneaMap, dustMap, brocade, throatMap, backMap, palmMap, claspMap, sleeveMap, skyline, pores,
] = await Promise.all([
  image('incursion').then((map) => {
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
  colourMap('incursion-dust'), colourMap('incursion-brocade'), colourMap('incursion-throat'), colourMap('incursion-back'),
  colourMap('incursion-palm'), colourMap('incursion-clasp'), colourMap('incursion-sleeve'), colourMap('incursion-skyline'),
  colourMap('incursion-pores'),
]);
filaments.wrapS = filaments.wrapT = THREE.MirroredRepeatWrapping;
fronts.wrapS = fronts.wrapT = THREE.MirroredRepeatWrapping;
skyline.wrapS = skyline.wrapT = THREE.MirroredRepeatWrapping;
skyline.anisotropy = 8;
tarmac.anisotropy = 8;
pores.wrapS = pores.wrapT = THREE.MirroredRepeatWrapping;
