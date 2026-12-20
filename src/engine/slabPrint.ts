import type { CanvasTexture } from 'three/webgpu';
import { backplateTexture, footerTexture, plaqueTexture, toTexture, type SlabPrint } from './textures';

// One worker for the session, with a bounded wait for font loading or an unresponsive worker.
let press: Worker | null = null;
let disabled = false;
let serial = 0;
const pending = new Map<number, (bitmap: ImageBitmap | null) => void>();

function stop(): void {
  disabled = true;
  press?.terminate();
  press = null;
  for (const finish of pending.values()) finish(null);
}

function request(job: SlabPrint): Promise<ImageBitmap | null> {
  if (disabled || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = serial++;
    const timer = setTimeout(stop, 2500);
    pending.set(id, (bitmap) => {
      clearTimeout(timer);
      pending.delete(id);
      resolve(bitmap);
    });
    try {
      if (!press) {
        press = new Worker(new URL('./slabPrint.worker.ts', import.meta.url), { type: 'module' });
        press.onerror = stop;
        press.onmessageerror = stop;
        press.onmessage = ({ data }: MessageEvent<{ id: number; bitmap: ImageBitmap | null }>) => {
          if (!data.bitmap) stop();
          else {
            const finish = pending.get(data.id);
            if (finish) finish(data.bitmap);
            else data.bitmap.close();
          }
        };
      }
      press.postMessage({ id, job });
    } catch {
      stop();
    }
  });
}

/** Speculative work must never fall back to painting on the main thread. */
export async function tryPrintSlab(job: SlabPrint): Promise<CanvasTexture | null> {
  const bitmap = await request(job);
  if (bitmap) {
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const out = c.getContext('bitmaprenderer');
    if (out) {
      out.transferFromImageBitmap(bitmap);
      return toTexture(c);
    }
    const ctx = c.getContext('2d');
    ctx?.drawImage(bitmap, 0, 0);
    bitmap.close();
    if (ctx) return toTexture(c);
  }
  return null;
}

/** Preserve CanvasTexture's Y convention, mipmaps, colour space and anisotropy on either backend. */
export async function printSlab(job: SlabPrint): Promise<CanvasTexture> {
  const texture = await tryPrintSlab(job);
  if (texture) return texture;
  switch (job.kind) {
    case 'plaque': return plaqueTexture(job.spec, job.scale);
    case 'footer': return footerTexture(job.spec, job.scale);
    case 'back': return backplateTexture(job.spec.rarity, job.spec);
  }
}
