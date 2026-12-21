#!/usr/bin/env node
/**
 * node scripts/textures/incursion-sd.mjs
 * Export the handheld texture set after changing a golden-void map.
 * Keep the phone's filter budget off the main thread and off the network.
 */
import sharp from 'sharp';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = fileURLToPath(new URL('../../public/assets/textures/', import.meta.url));
const dest = join(base, 'sd');
const names = (await readdir(base)).filter(n => /^incursion(?:-[a-z-]+)?\.webp$/.test(n)).sort();
if (!names.includes('incursion.webp')) throw Error('Missing planet atlas. Run scripts/textures/incursion.mjs first.');
await mkdir(dest, { recursive: true });

let full = 0, reduced = 0, pixels = 0;
for (const name of names) {
  const input = join(base, name);
  const image = sharp(input);
  const { width, height } = await image.metadata();
  const globe = name === 'incursion.webp';
  const size = globe ? 2048 : width === height ? 768 : 1152;
  // Separate channels in the globe encode height, clouds and city light.
  // Chroma subsampling would bleed lit coastlines into the cloud mask.
  // Match the native bitmap resampling on the close-ups. The high
  // frequency fields in the textile weave and stubble need the most care.
  const close = /^incursion-(hands|palm|pores|weft|twill|face|calm|lock|bracer|profile|hairline|diction|tailoring|sleeve|sash)\.webp$/.test(name);
  const kernel = close ? sharp.kernel.mks2021 : sharp.kernel.lanczos3;
  const codec = globe ? { lossless: true, effort: 5 } : { quality: close ? 91 : 88, alphaQuality: 97, effort: 5 };
  const out = await image.resize(size, size, { fit: 'inside', kernel, withoutEnlargement: true })
    .webp(codec).toFile(join(dest, name));
  full += (await stat(input)).size;
  reduced += out.size;
  pixels += out.width * out.height;
}
const mb = bytes => (bytes / 1e6).toFixed(2) + ' MB';
console.log(`${names.length} maps, ${mb(full)} → ${mb(reduced)} on the wire, ${mb(pixels * 4)} decoded as RGBA.`);
