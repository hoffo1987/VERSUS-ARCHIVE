import * as THREE from 'three/webgpu';
import {
  Fn, If, color, float, length, max, mix, normalize, positionLocal, smoothstep, texture, transformNormalToView,
  uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { RARITY, type Rarity } from '../config/rarity';
import { BRUSH_SHEAR, EDITION, REVERSE } from './slabDesign';
import { BACK_W, BACK_H, DIE_RECESS, getSlabDetail, type SlabDetail } from './slabParts';
import { crisp } from './detail';
import { getSurfaceDetail, pixelFootprint } from './materials';

/**
 * One pair of material atlases for the entire collection. The coordinates refer
 * to the 1254 px ImageGen masters, origin at the top left. The relief and the
 * metal are independent of the certificate, which changes during inspection.
 */
const SIZE = 1254;
const DIES: Record<Rarity, [x: number, y: number, radius: number]> = {
  common: [313, 280, 318],
  rare: [939, 280, 306],
  epic: [313, 922, 322],
  mythic: [939, 939, 281],
};
const FIELD = REVERSE.inner;
const IMPRESSION = 144;
const THROW = DIE_RECESS + 0.0084;
const maps: { sculpt?: THREE.Texture; metalli?: THREE.Texture } = {};
let ready: Promise<void> | undefined;
const plates = new Map<string, THREE.BufferGeometry>();

export function preloadSlabMaterials(): Promise<void> {
  if (ready) return ready;
  const loader = new THREE.TextureLoader();
  ready = Promise.all((['sculpt', 'metalli'] as const).map(async (key) => {
    try {
      const t = await loader.loadAsync('/assets/textures/slabs/' + key + '.webp');
      t.name = 'slab:' + key;
      t.colorSpace = key === 'sculpt' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.anisotropy = key === 'sculpt' ? 1 : 8;
      maps[key] = t;
    } catch {
      // The engraved archive mark and shader alloys work even on an offline
      // client that still has the previous asset cache.
      console.warn('[slab] Using the engraved fallback for ' + key);
    }
  })).then(() => undefined);
  return ready;
}

/** The quarter of the alloys' atlas a rarity is cut from. */
export function alloyQuarter(rarity: Rarity): THREE.Vector2 {
  const tier = RARITY[rarity].tier;
  return new THREE.Vector2(tier % 2 ? 0.75 : 0.25, tier > 1 ? 0.25 : 0.75);
}

/** The alloys, read at a point `p` of the case (null on a client that never got the atlas). */
export function alloyAt(p: THREE.Node<'vec3'>, quarter: THREE.Node<'vec2'>): THREE.Node<'vec3'> | null {
  const { metalli } = maps;
  if (!metalli) return null;
  const plane = p.xy.add(vec2(p.z, p.z.mul(BRUSH_SHEAR))).mul(vec2(0.404, 0.27));
  return crisp(texture(metalli, plane.add(quarter))).rgb as unknown as THREE.Node<'vec3'>;
}

/** One continuous grain across the face and both flanks. A shear through
 * the thickness keeps the stone from stretching into stripes on the cut. */
export function caseMetal(rarity: Rarity) {
  return alloyAt(positionLocal, uniform(alloyQuarter(rarity)))
    ?? color({ common: '#BCC2C9', rare: '#875030', epic: '#21334F', mythic: '#08080B' }[rarity]);
}

type V3 = THREE.Node<'vec3'>;

/** The die is scalar displacement data, never a layer of colour. Its low
 * frequencies move vertices. The residual normals and the contact shadow
 * retain the carved feathers, fur and veins below the tessellation pitch. */
export function struckMetal(rarity: Rarity, paper: V3, light: V3) {
  const { sculpt } = maps;
  const flat = transformNormalToView(vec3(0, 0, -1));
  if (!sculpt) return { albedo: paper, metal: float(0), normal: flat, height: float(0), cavity: float(0) };
  const { cx, cy, w, h } = REVERSE;
  const [x, y, radius] = DIES[rarity];
  const stamp = uniform(new THREE.Vector3(x, SIZE - y, radius / IMPRESSION));
  const centre = uv().mul(vec2(w, h)).sub(vec2(cx, h - cy));
  const r = length(centre);
  const field = float(1).sub(smoothstep(153, 157, r));
  const coord = centre.mul(stamp.z).add(stamp.xy).div(SIZE);
  const depth = texture(sculpt, coord);
  const px = float(BACK_W / w).div(stamp.z);
  const pitch = pixelFootprint(positionLocal).div(px).clamp(1.45, 28);
  const lod = pitch.log2();
  const texel = pitch.div(SIZE);
  const sample = (u: number, v: number) => depth.sample(coord.add(vec2(u, v).mul(texel))).level(lod).r;
  const full = getSurfaceDetail() === 'full';
  const surface = Fn(() => {
    const data = vec4(0).toVar();
    If(field.greaterThan(0), () => {
      const z = depth.sample(coord).level(lod).r.toVar();
      // Transformation of the slopes into slab axes: +u is -x on the reverse.
      const slope = vec2(sample(1, 0).sub(sample(-1, 0)), sample(0, -1).sub(sample(0, 1)))
        .mul(float(THROW * 0.5).div(px.mul(pitch))).clamp(-3.2, 3.2);
      const surround = depth.sample(coord).level(lod.add(2.5)).r;
      const cavity = smoothstep(0.005, 0.18, surround.sub(z)).toVar();
      if (full) {
        // March from the struck surface towards the actual inspection lamp.
        // Radii increase by octave so a curled wing can shade the inner well.
        const axis = vec2(light.x.negate(), light.y).div(px.mul(SIZE));
        const shadow = float(0).toVar();
        for (const [i, t] of [0.003, 0.008, 0.018, 0.037].entries()) {
          const blocker = depth.sample(coord.add(axis.mul(t))).level(lod.add(i * 0.35)).r;
          const clearance = blocker.sub(z).add(light.z.mul(t / THROW));
          shadow.assign(max(shadow, smoothstep(0.018, 0.17, clearance)));
        }
        cavity.assign(max(cavity, shadow.mul(smoothstep(0, 0.24, light.z.negate())).mul(0.84)));
      }
      data.assign(vec4(slope, z, cavity));
    });
    return data;
  })() as THREE.Node<'vec4'>;
  const height = surface.z;
  const cavity = surface.w;
  const normal = transformNormalToView(normalize(vec3(surface.xy, -1)));
  const metal = smoothstep(0.035, 0.13, height).mul(field);
  const stock = uniform(new THREE.Color(EDITION[rarity].enamel));
  const pool = stock.mul(float(1.65).sub(r.div(FIELD).mul(1.05)));
  const tint = uniform(new THREE.Color({ common: '#CDDAE6', rare: '#E69058', epic: '#43DAD9', mythic: '#F6C05A' }[rarity]));
  const rim = uniform(new THREE.Color({ common: '#8195A7', rare: '#994320', epic: '#9970E1', mythic: '#C07D29' }[rarity]));
  const patina = smoothstep(14, 150, r).mul(0.64).add(cavity.mul(0.34));
  const casting = mix(pool, mix(tint, rim, patina), metal).mul(float(1).sub(cavity.mul(0.66)));
  const albedo = mix(paper, casting, field);
  return { albedo, metal, normal, height, cavity };
}

/** Sample the very same height field at the physical mesh spacing. The
 * sub-pixel filter on the knockout removes sub-millimetre spikes at the lip. */
function readStrike(rarity: Rarity, steps: number): Uint8ClampedArray | null {
  const image = maps.sculpt?.image as HTMLImageElement | undefined;
  if (!image) return null;
  const [x, y, r] = DIES[rarity];
  const pitch = 2 * r * FIELD / IMPRESSION / steps;
  const side = steps + 1;
  const c = document.createElement('canvas');
  c.width = c.height = side;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingQuality = 'high';
  const w = side * pitch;
  g.drawImage(image, x - w / 2, y - w / 2, w, w, 0, 0, side, side);
  return g.getImageData(0, 0, side, side).data;
}

/** A continuous indexed plate. Only the small seal in the middle needs a grid.
 * Outside, the plain border and certificate are one flat strip per side. */
export function backplateGeometry(rarity: Rarity, detail: SlabDetail = getSlabDetail()): THREE.BufferGeometry {
  const key = rarity + detail + (maps.sculpt ? ':struck' : ':plain');
  const hit = plates.get(key);
  if (hit) return hit;
  const { w, h, cx, cy } = REVERSE;
  const n = detail === 'fine' ? 128 : 64;
  const pixels = readStrike(rarity, n);
  const plate = new THREE.PlaneGeometry(BACK_W, BACK_H, n + 2, n + 2);
  const position = plate.getAttribute('position');
  const tex = plate.getAttribute('uv');
  const station = (i: number, centre: number, size: number) =>
    i === 0 ? 0 : i === n + 2 ? size : centre + FIELD * ((i - 1) * 2 / n - 1);
  for (let j = 0; j <= n + 2; j++) for (let i = 0; i <= n + 2; i++) {
    const k = j * (n + 3) + i;
    const px = station(i, cx, w), py = station(j, cy, h);
    const r = Math.hypot(px - cx, py - cy);
    let z = 0;
    if (pixels && r < FIELD) {
      const q = ((j - 1) * (n + 1) + i - 1) * 4;
      const shoulder = 1 - THREE.MathUtils.smoothstep(r, 148, 166);
      z = (THROW * pixels[q]! / 255 - DIE_RECESS) * shoulder;
    }
    tex.setXY(k, px / w, 1 - py / h);
    position.setXYZ(k, (px / w - 0.5) * BACK_W, (0.5 - py / h) * BACK_H, z);
  }
  plate.computeVertexNormals();
  plate.rotateY(Math.PI);
  plates.set(key, plate);
  return plate;
}
