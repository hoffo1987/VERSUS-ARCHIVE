import * as THREE from 'three/webgpu';
import { RARITY_ORDER, type Rarity } from '../config/rarity';
import { hasSlabGeometry, mapSlabGeometry, slabGeometry, storeSlabGeometry, type SlabDetail } from './slabParts';
import type { PackedAttribute, PackedGeometry, Reply, Request } from './slabPrepare.worker';

function attribute(a: PackedAttribute): THREE.BufferAttribute {
  const out = new THREE.BufferAttribute(a.array, a.itemSize, a.normalized);
  out.name = a.name;
  out.gpuType = a.gpuType;
  return out.setUsage(a.usage);
}

function unpack(part: PackedGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(part.attributes)) g.setAttribute(name, attribute(a));
  if (part.index) g.setIndex(attribute(part.index));
  g.groups = part.groups;
  g.drawRange = part.drawRange;
  const [x, y, z, radius] = part.sphere;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
  return g;
}

/** One short-lived worker per cold switch. Accept each rarity as it arrives, even if a later one fails. */
async function prepare(detail: SlabDetail, rarities: Rarity[]): Promise<void> {
  if (typeof Worker !== 'undefined') {
    await new Promise<void>((resolve) => {
      let worker: Worker | undefined;
      const waiting = new Set(rarities);
      const timer = setTimeout(finish, 8000);
      function finish(): void {
        clearTimeout(timer);
        worker?.terminate();
        resolve();
      }
      try {
        worker = new Worker(new URL('./slabPrepare.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = (event) => {
          event.preventDefault();
          finish();
        };
        worker.onmessageerror = finish;
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          try {
            if (!waiting.delete(data.rarity)) return finish();
            if (!hasSlabGeometry(detail, data.rarity)) {
              storeSlabGeometry(detail, data.rarity, mapSlabGeometry(data.set, unpack));
            }
            if (!waiting.size) finish();
          } catch {
            finish();
          }
        };
        worker.postMessage({ detail, rarities } satisfies Request);
      } catch {
        finish();
      }
    });
  }

  // Missing worker, timeout or transfer failure. Yield between synchronous builds and keep the
  // current detail selected until the caller is ready to change all the live slabs together.
  for (const rarity of rarities) {
    if (hasSlabGeometry(detail, rarity)) continue;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    slabGeometry(rarity, detail);
  }
}

const pending = new Map<SlabDetail, Promise<void>>();

export async function prepareSlabDetail(detail: SlabDetail): Promise<void> {
  const active = pending.get(detail);
  if (active) return active;
  const missing = RARITY_ORDER.filter((rarity) => !hasSlabGeometry(detail, rarity));
  if (!missing.length) return;
  const job = prepare(detail, missing).finally(() => pending.delete(detail));
  pending.set(detail, job);
  return job;
}
