import * as THREE from 'three/webgpu';
import type { BurstOptions, Matter } from '../particles';
import { SolidFragments } from './solids';
import { SimulatedSprites } from './sprites';
import { ParticleWorld, type Well } from './world';
import { DuelFlow } from './flow';

export type { Well } from './world';

/**
 * Particles simulated on the GPU (computers with WebGPU; elsewhere `ParticlePool`). Once a frame: the bursts asked
 * since the last one are born, every living particle takes a step (its throw, its weight, the air, the blows, the
 * slabs and the table it runs into), and the sprites and the fragments are drawn from the same memory, which never
 * comes back to the CPU. A quiet table runs no shader and draws nothing.
 */

const ADDITIVE = 12288;
const ALPHA = 4096;
const SOLID = 4096;
const GLASS = 2048;
/** How many chips a burst of solid fragments throws for each one asked: sprites stood for more than they were. */
const SOLID_CROWD = 3;
/** The longest step, seconds: a stall of the page must not send everything through the table. */
const LONGEST = 1 / 30;
const MAX_STEPS = 4;

export class ParticleSim {
  readonly flow = new URLSearchParams(location.search).get('flow') === '0' ? null : new DuelFlow();
  private readonly world = new ParticleWorld(this.flow);
  private readonly add = new SimulatedSprites(ADDITIVE, 'add', this.world);
  private readonly alpha = new SimulatedSprites(ALPHA, 'alpha', this.world);
  private readonly solid = new SolidFragments(SOLID, this.world, false);
  private readonly glass = new SolidFragments(GLASS, this.world, true);
  private readonly renderer: THREE.WebGPURenderer;
  private readonly work: THREE.ComputeNode[] = [];
  private readonly emitters = [this.alpha.sprite, this.add.sprite, this.solid.mesh, this.glass.mesh];

  constructor(renderer: THREE.WebGPURenderer, parent: THREE.Object3D) {
    this.renderer = renderer;
    parent.add(...this.emitters);
  }

  /** Compiles the shaders that move the particles (the ones that draw them are part of the scene). */
  warm(): void {
    const all = [this.add, this.alpha, this.solid, this.glass].flatMap((p) => p.shaders);
    for (const s of all) s.count = 1;
    if (this.flow) all.push(...this.flow.shaders);
    this.renderer.compute(all);
  }

  burst(o: BurstOptions, density: number): void {
    const matter = matterOf(o);
    const count = Math.max(1, Math.round(o.count * (o.count > 1 ? (o.crowd ?? (matter ? SOLID_CROWD : 1)) * density : 1)));
    if (o.count <= 0) return;
    if (matter) (matter === 'glass' ? this.glass : this.solid).burst(o, count, matter);
    else (o.blend === 'alpha' ? this.alpha : this.add).burst(o, count);
  }

  /** A blow felt by everything loose within `radius` of `at`, thrown away from it at `speed`. */
  gust(at: THREE.Vector3, speed: number, radius: number): void {
    this.world.gust(at, speed, radius);
    this.flow?.source(at, radius, 0, 0, speed * 0.72);
  }

  /** A pull that lasts until the returned function is called. */
  well(well: Well): () => void {
    return this.world.addWell(well);
  }

  /** Moves everything by `dt` seconds of the particle clock. */
  step(dt: number, warming = false): void {
    const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / LONGEST)));
    const substep = dt / steps;
    const work = this.work;
    for (let i = 0; i < steps; i++) {
      const now = this.world.clock.value + substep;
      work.length = 0;
      this.add.prepare(now, work);
      this.alpha.prepare(now, work);
      this.solid.prepare(now, substep, work);
      this.glass.prepare(now, substep, work);
      this.world.read(substep, work.length > 0 || (i === 0 && !!this.flow), i, steps);
      if (i === 0) this.flow?.prepare(dt, this.world, work);
      if (work.length) this.renderer.compute(work);
    }
    // Three skips the draw at count zero, but still prepares bindings and
    // shadow variants. Leave the emitters visible for the two boot renders.
    for (const emitter of this.emitters) emitter.visible = warming || (emitter as { count: number }).count > 0;
  }

  clear(): void {
    this.add.clear();
    this.alpha.clear();
    this.solid.clear();
    this.glass.clear();
    this.world.clear();
    this.flow?.clear();
  }
}

/** Solid when the burst says so, or when it is opaque chips: every choreography calls those rubble. */
function matterOf(o: BurstOptions): Matter | null {
  if (o.solid === false) return null;
  return o.solid ?? (o.shape === 'shard' && o.blend === 'alpha' ? 'stone' : null);
}
