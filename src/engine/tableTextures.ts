import * as THREE from 'three/webgpu';

/**
 * Local maps in public/assets/textures/table/, loaded once. scripts/build-table-textures.mjs processes
 * the original master pack. The additional scans are documented under docs/art-pack/.
 *
 *   *Albedo            sRGB colour
 *   *Ahr   (tileable)  R = ambient occlusion, G = height, B = roughness (stretched to 0..1 over its own range)
 *   *Orm   (UV-mapped) R = ambient occlusion, G = roughness, B = metallic
 *   *Normal            tangent space, OpenGL (+Y up)
 *   *Emissive          sRGB colour
 */
const DIR = '/assets/textures/table/';

/** 'repeat' for seamless crops, 'mirror' for the knurl and mineral pattern. */
type Wrap = 'repeat' | 'mirror' | 'clamp';

const DEFS = {
  // Grayscale aggregate and pores, shared by the polished floor and the unfinished concrete.
  concrete: ['honed_concrete', false, 'mirror'],
  // Blued plate, a monochrome reflectance and roughness variation in linear space.
  tempered: ['tempered_steel', false, 'mirror'],
  chassisAlbedo: ['chassis_albedo', true, 'repeat'],
  chassisAhr: ['chassis_ahr', false, 'repeat'],
  creamAlbedo: ['cream_albedo', true, 'repeat'],
  creamAhr: ['cream_ahr', false, 'repeat'],
  brassAlbedo: ['brass_albedo', true, 'repeat'],
  brassAhr: ['brass_ahr', false, 'repeat'],
  knurlAlbedo: ['knurl_albedo', true, 'mirror'],
  knurlAhr: ['knurl_ahr', false, 'mirror'],
  plaqueAlbedo: ['plaque_albedo', true, 'clamp'],
  plaqueNormal: ['plaque_normal', false, 'clamp'],
  plaqueOrm: ['plaque_orm', false, 'clamp'],
  glassP1Albedo: ['glass_p1_albedo', true, 'clamp'],
  glassP1Normal: ['glass_p1_normal', false, 'clamp'],
  glassP1Orm: ['glass_p1_orm', false, 'clamp'],
  glassP1Emissive: ['glass_p1_emissive', true, 'clamp'],
  glassP2Albedo: ['glass_p2_albedo', true, 'clamp'],
  glassP2Normal: ['glass_p2_normal', false, 'clamp'],
  glassP2Orm: ['glass_p2_orm', false, 'clamp'],
  glassP2Emissive: ['glass_p2_emissive', true, 'clamp'],
  dialAlbedo: ['dial_albedo', true, 'clamp'],
  dialNormal: ['dial_normal', false, 'clamp'],
  dialOrm: ['dial_orm', false, 'clamp'],
  cardbackAlbedo: ['cardback_albedo', true, 'clamp'],
  cardbackNormal: ['cardback_normal', false, 'clamp'],
  cardbackOrm: ['cardback_orm', false, 'clamp'],
} as const satisfies Record<string, readonly [file: string, srgb: boolean, wrap: Wrap]>;

export type TableTextureKey = keyof typeof DEFS;
export type TableTextures = Record<TableTextureKey, THREE.Texture>;

/** File names (without extension) of every map, for the asset audit. */
export const TABLE_TEXTURE_FILES: readonly string[] = Object.values(DEFS).map((d) => d[0]);

let set: TableTextures | null = null;
let ready: Promise<void> | null = null;

function start(): void {
  const loader = new THREE.TextureLoader();
  const pending: Promise<void>[] = [];
  const out = {} as TableTextures;
  for (const key of Object.keys(DEFS) as TableTextureKey[]) {
    const [file, srgb, wrap] = DEFS[key];
    pending.push(
      new Promise<void>((resolve) => {
        const tex = loader.load(`${DIR}${file}.webp`, () => resolve(), undefined, () => {
          console.error(`[table] texture missing: ${file}.webp`);
          resolve();
        });
        tex.name = `table:${file}`;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = tex.wrapT =
          wrap === 'repeat' ? THREE.RepeatWrapping : wrap === 'mirror' ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping;
        // the table is seen at a grazing angle from every gameplay camera
        tex.anisotropy = 16;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        out[key] = tex;
      }),
    );
  }
  set = out;
  ready = Promise.all(pending).then(() => undefined);
}

/** The table's maps. The textures exist at once and fill in as their files arrive (see `preloadTableTextures`). */
export function tableTextures(): TableTextures {
  if (!set) start();
  return set!;
}

/** Resolves once every map is decoded: awaited at boot, before the scene builds its materials. */
export function preloadTableTextures(): Promise<void> {
  if (!ready) start();
  return ready!;
}
