import { paintOffscreen, type SlabPrint } from './textures';
import syne800 from '@fontsource/syne/files/syne-latin-800-normal.woff2?url';
import syne800Ext from '@fontsource/syne/files/syne-latin-ext-800-normal.woff2?url';
import oswald600 from '@fontsource/oswald/files/oswald-latin-600-normal.woff2?url';
import oswald600Ext from '@fontsource/oswald/files/oswald-latin-ext-600-normal.woff2?url';
import jetbrains400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import jetbrains400Ext from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-400-normal.woff2?url';
import jetbrains700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url';
import jetbrains700Ext from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-700-normal.woff2?url';

// Workers have a separate FontFaceSet. Load the same Latin and Latin Extended subsets as ensureFonts.
function pair(family: string, weight: string, base: string, ext: string): FontFace[] {
  return [ext, base].map((url) => new FontFace(family, `url("${url}")`, { weight }));
}

const scope = self as unknown as {
  fonts: FontFaceSet;
  postMessage(message: { id: number; bitmap: ImageBitmap | null }, transfer: Transferable[]): void;
};
const ready = Promise.all([
  ...pair('Syne', '800', syne800, syne800Ext),
  ...pair('Oswald', '600', oswald600, oswald600Ext),
  ...pair('JetBrains Mono', '400', jetbrains400, jetbrains400Ext),
  ...pair('JetBrains Mono', '700', jetbrains700, jetbrains700Ext),
].map((font) => font.load())).then((loaded) => {
  // Keep the normal Latin face last (highest priority) regardless of network completion order.
  for (const font of loaded) scope.fonts.add(font);
  return true;
}).catch(() => false);

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: SlabPrint }>) => {
  const { id, job } = data;
  try {
    if (await ready) {
      const bitmap = paintOffscreen(job);
      scope.postMessage({ id, bitmap }, [bitmap]);
      return;
    }
  } catch {
    // An unsupported worker canvas or transfer uses the document's renderer.
  }
  scope.postMessage({ id, bitmap: null }, []);
};
