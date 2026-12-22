import type * as THREE from 'three/webgpu';
import type { FxScope } from '../VFXManager';
import { Double } from './Double';

/**
 * The slabs in pieces there are: two, built at boot with their programs. A placement or a duel takes one, the final
 * swap both. A double is held by the scope of the choreography that moves it: when a match is torn down, `clear`
 * disposes those scopes, and they give it back.
 */
export class Doubles {
  private readonly all: Double[];
  private readonly held = new Map<Double, FxScope>();

  constructor(root: THREE.Object3D, count = 2) {
    this.all = Array.from({ length: count }, () => new Double(root));
  }

  get meshes(): THREE.Mesh[] {
    return this.all.map((d) => d.mesh);
  }

  /** Is there one to take? */
  get ready(): boolean {
    return this.held.size < this.all.length;
  }

  take(holder: FxScope): Double | null {
    const d = this.all.find((o) => !this.held.has(o));
    if (d) this.held.set(d, holder);
    return d ?? null;
  }

  /** Put it away. The real slab shows again in its place, unless `show` is false. */
  give(d: Double, show = true): void {
    d.undress(show);
    this.held.delete(d);
  }

  /** Behind the boot curtain they are drawn, of no size: the shadow pass only builds programs for what it meets. */
  rehearse(on: boolean): void {
    for (const d of this.all) if (!this.held.has(d)) d.mesh.visible = on;
  }

  /** Once a frame, before it is drawn. */
  update(): void {
    for (const d of this.all) d.rest();
  }

  /** Stop every choreography that holds one. */
  clear(): void {
    for (const holder of new Set(this.held.values())) holder.dispose();
    for (const d of this.held.keys()) d.undress(true);
    this.held.clear();
  }
}
