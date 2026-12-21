import type { DataTexture } from 'three/webgpu';

/** Bake short runs of texels in spare frames. If the first draw arrives in
 * the middle of a texture it finishes the same buffer synchronously. */
export function palette<Key extends string>(bake: (key: Key) => Generator<void, DataTexture>) {
  const ready = new Map<Key, DataTexture>();
  const pending = new Map<Key, Generator<void, DataTexture>>();
  function* prime(key: Key) {
    if (ready.has(key)) return;
    const work = pending.get(key) ?? bake(key);
    pending.set(key, work);
    while (!ready.has(key)) {
      const step = work.next();
      if (step.done) {
        ready.set(key, step.value);
        pending.delete(key);
        return;
      }
      yield;
    }
  }
  function get(key: Key) {
    if (!ready.has(key)) {
      const task = prime(key);
      while (!task.next().done) { /* finish the remaining rows */ }
    }
    return ready.get(key)!;
  }
  return { prime, get };
}
