import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, abs, clamp, cross, dot, float, instanceIndex, int, ivec3, length, max, min,
  smoothstep, storageTexture3D, texture3D, texture3DLoad, uniform, uniformArray, vec3, vec4,
} from 'three/tsl';
import { PEDESTAL } from '../../engine/layout';
import type { V3, V4 } from './bursts';
import type { ParticleWorld, Well } from './world';

/**
 * Air around the duel. Each cell stores world velocity and heat. Keep the final texture stable so that
 * every volume, dust sprite and particle reads the same state, even on frames without a simulation step.
 * Isotropic cells make the pressure gradient independent of the aspect ratio of the box.
 */
const X = 40, Y = 24, Z = 24;
const CELLS = X * Y * Z;
const H = 0.25;
const X0 = -X * H / 2, Y0 = -H, Z0 = PEDESTAL.z - Z * H / 2;
const INPUTS = 6, CARDS = 3;
const TAIL = 1.35;
const rows = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());

function grid(name: string, pressure = false): THREE.Storage3DTexture {
  const t = new THREE.Storage3DTexture(X, Y, Z);
  t.name = name;
  t.generateMipmaps = false;
  t.type = pressure ? THREE.FloatType : THREE.HalfFloatType;
  t.format = pressure ? THREE.RedFormat : THREE.RGBAFormat;
  if (pressure) t.minFilter = t.magFilter = THREE.NearestFilter;
  return t;
}

function cell() {
  const i = int(instanceIndex);
  return ivec3(i.mod(X), i.div(X).mod(Y), i.div(X * Y)).toVar();
}

function uvw(p: V3) {
  return p.sub(vec3(X0, Y0, Z0)).mul(vec3(1 / (X * H), 1 / (Y * H), 1 / (Z * H)));
}

function inDomain(x: number, y: number, z: number, r: number): boolean {
  return Math.abs(x) < X * H / 2 + r && y > Y0 - r && y < Y0 + Y * H + r && Math.abs(z - PEDESTAL.z) < Z * H / 2 + r;
}

export class DuelFlow {
  private readonly field = grid('Duel.VelocityHeat');
  private readonly predicted = grid('Duel.Predict');
  private readonly pressure = grid('Duel.Pressure', true);
  private readonly sources = rows(INPUTS * 2);
  private readonly inputs = uniformArray(this.sources, 'vec4');
  private readonly count = uniform(0, 'int');
  private readonly cards = rows(CARDS * 4);
  private readonly obstacles = uniformArray(this.cards, 'vec4');
  private readonly cardCount = uniform(0, 'int');
  private readonly dt = uniform(0);
  private readonly keep = uniform(0);
  private readonly gain = uniform(0);
  private pending = 0;
  private elapsed = 0;
  private remaining = 0;
  readonly shaders = [this.advect(), this.divergence(), this.project()];

  /** One filtered read, including at the mesh vertices. The border cells are always zero. */
  sample(world: V3): V4 {
    return texture3D(this.field, uvw(world), float(0)).mul(this.gain) as V4;
  }

  /** Volume sources are rates. Impacts are impulses and are consumed exactly once, including at hit-stop. */
  source(at: THREE.Vector3, radius: number, heat: number, swirl: number, impulse = 0, pull = 0): void {
    if (this.pending >= INPUTS || radius <= 0 || !inDomain(at.x, at.y, at.z, radius)) return;
    const i = this.pending++ * 2;
    this.sources[i]!.set(at.x, at.y, at.z, 1 / Math.max(0.35, radius));
    this.sources[i + 1]!.set(heat, swirl, impulse, pull);
  }

  /** Match the handedness of ParticleWorld's sustained pulls. */
  well({ at, radius, pull, swirl }: Well): void {
    if (Math.abs(pull) < 0.01) return;
    const power = THREE.MathUtils.clamp(pull, -24, 24);
    this.source(at, radius, 0, -swirl * power / 16, 0, power);
  }

  clear(): void {
    // Don't read back or clear the GPU textures. The first step of the next event ignores old data.
    this.pending = this.elapsed = this.remaining = this.gain.value = this.keep.value = 0;
    this.cardCount.value = this.count.value = 0;
  }

  /** At most one solve per displayed frame, in the same submission as particle motion. */
  prepare(delta: number, world: ParticleWorld, work: THREE.ComputeNode[]): void {
    let n = 0;
    let moving = false;
    for (let i = 0; i < world.boxCount.value * 4; i += 4) {
      const c = world.boxes[i]!;
      if (c.y < 0.22 || !inDomain(c.x, c.y, c.z, 0.8)) continue;
      const v = world.boxes[i + 3]!;
      const fast = v.x * v.x + v.y * v.y + v.z * v.z > 0.64;
      moving ||= fast;
      if (n >= CARDS && !fast) continue;
      const k = Math.min(n, CARDS - 1) * 4;
      for (let j = 0; j < 4; j++) this.cards[k + j]!.copy(world.boxes[i + j]!);
      n = Math.min(CARDS, n + 1);
    }
    const awake = this.remaining > 0;
    if (this.pending || moving) this.remaining = TAIL;
    else if (!awake) return;
    else this.remaining = Math.max(0, this.remaining - delta);
    this.gain.value = THREE.MathUtils.smoothstep(this.remaining, 0, 0.38);
    if (!this.remaining) {
      this.elapsed = 0;
      return;
    }

    this.elapsed += delta;
    // Keep a pending impulse through short frames. Continuous inputs will be resubmitted by their volumes.
    if (this.elapsed < 1 / 90 && awake) {
      let kept = 0;
      for (let i = 0; i < this.pending * 2; i += 2) {
        if (this.sources[i + 1]!.z === 0) continue;
        this.sources[kept++]!.copy(this.sources[i]!);
        this.sources[kept++]!.copy(this.sources[i + 1]!);
      }
      this.pending = kept / 2;
      return;
    }
    this.dt.value = Math.min(this.elapsed, 0.05);
    this.elapsed = 0;
    this.keep.value = awake ? Math.exp(-2.5 * this.dt.value) : 0;
    this.cardCount.value = n;
    this.count.value = this.pending;
    this.pending = 0;
    work.unshift(...this.shaders);
  }

  private advect(): THREE.ComputeNode {
    const dt = this.dt;
    return Fn(() => {
      const id = cell();
      const p = vec3(id).add(0.5).mul(H).add(vec3(X0, Y0, Z0)).toVar();
      // Semi-Lagrangian backtrace. Dissipation and a bounded time step prevent a long frame amplifying a blast.
      const here = texture3DLoad(this.field, id);
      const origin = p.sub(here.xyz.mul(dt).mul(this.keep));
      const prev = texture3D(this.field, uvw(origin), float(0)).mul(this.keep).toVar();
      const v = prev.xyz.toVar();
      const heat = prev.w.toVar();
      Loop(this.count, ({ i }: { readonly i: THREE.Node<'int'> }) => {
        const a = this.inputs.element(i.mul(2)) as unknown as V4;
        const b = this.inputs.element(i.mul(2).add(1)) as unknown as V4;
        const d = p.sub(a.xyz).mul(a.w).toVar();
        const r2 = dot(d, d).toVar();
        If(r2.lessThan(1), () => {
          const falloff = r2.oneMinus().pow2().toVar();
          const turn = vec3(d.z, 0, d.x.negate());
          // The front rolls back over itself: an expanding vortex ring about the impact's vertical.
          const roll = vec3(d.x.mul(d.y), float(0.16).sub(dot(d.xz, d.xz)), d.z.mul(d.y));
          const radial = d.div(max(length(d), 0.13));
          const impulse = radial.add(roll.mul(1.7)).mul(b.z);
          const acceleration = turn.mul(b.y).mul(16).sub(radial.mul(b.w));
          v.addAssign(impulse.add(acceleration.mul(dt)).mul(falloff));
          heat.addAssign(b.x.mul(falloff).mul(dt).mul(8));
        });
      });
      heat.assign(clamp(heat, 0, 1));
      v.y.addAssign(heat.mul(dt).mul(13));

      // The slab entrains air near its faces. Remove the inward part of the relative velocity
      // and steer the displaced air towards the nearest edges, in the slab's own moving frame.
      Loop(this.cardCount, ({ i }: { readonly i: THREE.Node<'int'> }) => {
        const row = (k: number) => this.obstacles.element(i.mul(4).add(k)) as unknown as V4;
        const d = p.sub(row(0).xyz).toVar();
        If(dot(d, d).lessThan(5), () => {
          const x = row(1), y = row(2), motion = row(3);
          const normal = cross(x.xyz, y.xyz).toVar();
          const local = vec3(dot(d, x.xyz), dot(d, y.xyz), dot(d, normal)).toVar();
          const gap = max(abs(local).sub(vec3(x.w, y.w, motion.w)), vec3(0));
          const contact = smoothstep(0.03, 0.55, length(gap)).oneMinus().toVar();
          const speed = motion.xyz.mul(min(float(1), float(7).div(max(length(motion.xyz), 0.01))));
          const rel = v.sub(speed).toVar();
          const into = dot(rel, normal);
          const along = x.xyz.mul(local.x).add(y.xyz.mul(local.y));
          const escape = along.div(max(length(along), 0.22)).mul(abs(into)).mul(0.44);
          v.addAssign(escape.sub(normal.mul(into)).sub(rel.mul(dt.mul(4))).mul(contact));
          heat.mulAssign(contact.mul(-0.45).add(1));
        });
      });
      storageTexture3D(this.predicted).store(id, vec4(v.clamp(-6, 6), heat));
    })().compute(CELLS).setName('Duel.Advect');
  }

  /** One Jacobi pressure iteration from zero. The cell spacing cancels against the backward gradient below. */
  private divergence(): THREE.ComputeNode {
    return Fn(() => {
      const id = cell();
      const read = (x: number, y: number, z: number) =>
        texture3DLoad(this.predicted, ivec3(min(vec3(id).add(vec3(x, y, z)), vec3(X - 1, Y - 1, Z - 1))));
      const v = read(0, 0, 0).xyz.toVar();
      const div = read(1, 0, 0).x.sub(v.x).add(read(0, 1, 0).y.sub(v.y)).add(read(0, 0, 1).z.sub(v.z));
      storageTexture3D(this.pressure).store(id, vec4(div.mul(-1 / 6), 0, 0, 0));
    })().compute(CELLS).setName('Duel.Divergence');
  }

  private project(): THREE.ComputeNode {
    return Fn(() => {
      const id = cell();
      const read = (x: number, y: number, z: number) =>
        texture3DLoad(this.pressure, ivec3(max(vec3(id).sub(vec3(x, y, z)), vec3(0)))).r;
      const grad = vec3(read(0, 0, 0)).sub(vec3(read(1, 0, 0), read(0, 1, 0), read(0, 0, 1)));
      const prediction = texture3DLoad(this.predicted, id).toVar();
      const v = prediction.xyz.sub(grad).toVar();
      // The bottom interior cell sits over the table. Don't advect hot gas through it.
      If(id.y.equal(1), () => { v.y.assign(max(v.y, 0)); });
      const edge = min(vec3(id), vec3(X - 1, Y - 1, Z - 1).sub(vec3(id)));
      const fade = smoothstep(0, 2, min(edge.x, min(edge.y, edge.z)));
      storageTexture3D(this.field).store(id, vec4(v, prediction.w).mul(fade));
    })().compute(CELLS).setName('Duel.Project');
  }
}
