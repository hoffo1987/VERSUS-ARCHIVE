import * as THREE from 'three/webgpu';

/**
 * A portrait on its way to the GPU. An `<img>` is decoded twice: once by the page, and again, on the main thread, in
 * the very call that copies it to a texture (6 ms and more each: a dropped frame whenever a portrait arrives). An
 * `ImageBitmap` is decoded once, off the main thread, and already lies the way the GPU reads it: the copy costs
 * 0.4 ms.
 */
export async function loadPortraitImage(url: string): Promise<THREE.Texture> {
  if (!(await bitmapsTurn())) return fromElement(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const tex = new THREE.Texture(await createImageBitmap(await res.blob(), UPRIGHT));
  // the bitmap's first row is the bottom of the portrait: the copy has nothing left to turn
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

const UPRIGHT: ImageBitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

/**
 * Once the picture is on the GPU, a small copy still tells its shape and
 * colours to portraitGrid.ts. The full bitmap can be several MiB.
 */
export async function dropPixels(tex: THREE.Texture): Promise<void> {
  const full = tex.image as unknown;
  if (typeof ImageBitmap === 'undefined' || !(full instanceof ImageBitmap)) return;
  const preview = await createImageBitmap(full, { resizeWidth: full.width / 4, resizeHeight: full.height / 4, resizeQuality: 'high' });
  // An eviction can race the off-thread resize. Don't attach a fresh backing
  // store to a texture that's already left the cache.
  if (!full.width || tex.image !== full) {
    preview.close();
    return;
  }
  tex.image = preview;
  full.close();
}

/** Final eviction only. Three releases the GPU texture, the cache owns the bitmap. */
export function disposePortrait(tex: THREE.Texture): void {
  tex.dispose();
  const image = tex.image as unknown;
  if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
}

async function fromElement(url: string): Promise<THREE.Texture> {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  await (tex.image as HTMLImageElement).decode().catch(() => undefined);
  return tex;
}

let turns: Promise<boolean> | null = null;

/** Older browsers have `createImageBitmap` but ignore its options: a two-pixel picture tells. */
function bitmapsTurn(): Promise<boolean> {
  return (turns ??= (async () => {
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 2;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 1, 1);
      const blob = await new Promise<Blob | null>((done) => c.toBlob(done));
      const turned = await createImageBitmap(blob!, UPRIGHT);
      g.clearRect(0, 0, 1, 2);
      g.drawImage(turned, 0, 0);
      turned.close();
      return g.getImageData(0, 1, 1, 1).data[3]! > 128;
    } catch {
      return false;
    }
  })());
}
