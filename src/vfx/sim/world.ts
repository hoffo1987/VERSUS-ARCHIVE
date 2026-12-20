import * as THREE from 'three/webgpu';
import { Fn, If, Loop, abs, clamp, cos, cross, dot, exp, float, int, length, max, min, mix, normalize, select, sin, step, uniform, uniformArray, vec3 } from 'three/tsl';
import { PANEL_TOP, PEDESTAL, SLAB, TABLE } from '../../engine/layout';
import { FACE_Z, GLASS_BEVEL, GLASS_THICKNESS, GLASS_Z } from '../../engine/slabParts';
import { liveSlabs, type Slab } from '../../engine/SlabFactory';
import type { Float, V3 } from './bursts';
import type { DuelFlow } from './flow';

/**
 * The vault as a particle meets it: the top of the table with its decks and pedestal, every slab that stands or
 * flies over it, the air between them and what stirs it. All of it is a handful of numbers refreshed each frame;
 * the shaders that move the particles ask it what they run into and what carries them.
 */

/** Slabs that can stop a particle at once: both teams and the one on the pedestal. */
const BOXES = 16;
/** Blows felt in the same frame, and pulls that last. */
const GUSTS = 4;
const WELLS = 2;
/** A slab that moves faster than this between two frames was put there, it did not fly: it pushes nothing. */
const TELEPORT = 40;
/** Front and back planes measured from the centre of an unscaled case. */
const FRONT = GLASS_Z + GLASS_THICKNESS - GLASS_BEVEL;
const BACK = FACE_Z + 0.01;
const GLASS_INSET = 0.0476;
/** Top of the gunmetal shell (the decks stand proud of it, `PANEL_TOP`). */
const SHELL_TOP = 0.03;
const STEP_TOP = 0.145;
const DISC_R = 0.92;

/** A pull that lasts: what is loose within `radius` goes towards `at`, turning around it. */
export interface Well {
  at: THREE.Vector3;
  radius: number;
  /** Acceleration at the centre (negative: pushes away). */
  pull: number;
  /** Sideways share of the pull, around the vertical. */
  swirl: number;
}

/** A variable of a compute shader, changed in place. */
export type Var3 = THREE.VarNode<'vec3', V3>;

/** A particle inside a compute shader: where it is and how fast, changed in place by what it meets. */
export interface Body {
  position: Var3;
  velocity: Var3;
}

/** How a particle takes a hit. */
export interface Touch {
  /** Reach of the particle around its centre. */
  reach: Float;
  /** Share of the speed given back by the surface, and share kept along it. */
  bounce: Float;
  slide: Float;
  /** Delayed births fly only for the part of the step after birth. */
  elapsed?: Float;
  /** Weightless streaks can hit the glass without landing on the table. */
  lands?: Float;
}

const blank = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();

export class ParticleWorld {
  constructor(private readonly flow: DuelFlow | null = null) {}

  /** Seconds simulated this step, and since the beginning. */
  readonly dt = uniform(0);
  readonly clock = uniform(0);
  /** Four rows per slab: centre/radius, x/half-width, y/half-height, velocity/half-depth. */
  readonly boxes = blank(BOXES * 4);
  readonly boxCount = uniform(0, 'int');
  private readonly forces = blank((GUSTS + WELLS) * 2);
  private readonly gustCount = uniform(0, 'int');
  private readonly wellCount = uniform(0, 'int');
  private readonly boxRows = uniformArray(this.boxes, 'vec4');
  private readonly forceRows = uniformArray(this.forces, 'vec4');
  private readonly wells = new Set<Well>();
  private last = new WeakMap<Slab, THREE.Vector3>();
  private gusts = 0;

  /** A blow: what is loose within `radius` is thrown away from `at` (speed at the centre), and up off the table. */
  gust(at: THREE.Vector3, speed: number, radius: number): void {
    if (this.gusts === GUSTS) return;
    const i = this.gusts++ * 2;
    this.forces[i]!.set(at.x, at.y, at.z, radius);
    this.forces[i + 1]!.set(speed, 0, 0, 0);
  }

  addWell(well: Well): () => void {
    this.wells.add(well);
    return () => this.wells.delete(well);
  }

  clear(): void {
    this.gusts = 0;
    this.wells.clear();
    this.last = new WeakMap();
  }

  /** Reads the scene before a step of `dt` seconds. */
  read(dt: number, active: boolean, index = 0, steps = 1): void {
    this.dt.value = dt;
    this.clock.value += dt;
    // The scene already holds the end pose. Spread the remaining travel over the remaining steps.
    const remaining = steps - index;
    const k = dt > 1e-5 ? 1 / (dt * remaining) : 0;
    let n = 0;
    for (const slab of liveSlabs()) {
      if (n === BOXES) break;
      if (!slab.group.parent?.visible || !slab.group.visible || !slab.body.visible) {
        this.last.delete(slab);
        continue;
      }
      slab.body.updateWorldMatrix(true, false);
      slab.body.matrixWorld.extractBasis(_x, _y, _z);
      const sz = _z.length();
      const p = _z.setFromMatrixPosition(slab.body.matrixWorld);
      const sx = _x.length();
      const sy = _y.length();
      if (p.lengthSq() > 900 || Math.min(sx, sy, sz) < 0.05) {
        this.last.delete(slab);
        continue;
      }
      const i = n++ * 4;
      const before = this.last.get(slab);
      // Even at rest the next burst needs the velocity since the last frame, not since the last burst.
      if (!active) {
        if (before) before.copy(p);
        else this.last.set(slab, p.clone());
        continue;
      }
      const hx = SLAB.W * sx * 0.5;
      const hy = SLAB.H * sy * 0.5;
      const v = this.boxes[i + 3]!;
      let speed = 0;
      if (before) {
        v.set((p.x - before.x) * k, (p.y - before.y) * k, (p.z - before.z) * k, FACE_Z * sz);
        speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
        if (speed > TELEPORT) {
          v.set(0, 0, 0, v.w);
          speed = 0;
        } else if (remaining > 1 && k > 0) p.lerp(before, 1 - 1 / remaining);
        before.copy(p);
      } else {
        v.set(0, 0, 0, FACE_Z * sz);
        this.last.set(slab, p.clone());
      }
      const radius = Math.sqrt(hx * hx + hy * hy + (FRONT * sz) ** 2) + speed * dt;
      this.boxes[i]!.set(p.x, p.y, p.z, radius);
      this.boxes[i + 1]!.set(_x.x / sx, _x.y / sx, _x.z / sx, hx);
      this.boxes[i + 2]!.set(_y.x / sy, _y.y / sy, _y.z / sy, hy);
    }
    this.boxCount.value = n;
    this.gustCount.value = this.gusts;
    this.gusts = 0;
    if (!active) return;
    let w = 0;
    for (const well of this.wells) {
      if (w === WELLS) break;
      if (index === 0) this.flow?.well(well);
      const i = (GUSTS + w++) * 2;
      this.forces[i]!.set(well.at.x, well.at.y, well.at.z, well.radius);
      this.forces[i + 1]!.set(well.pull, well.swirl, 0, 0);
    }
    this.wellCount.value = w;
  }

  /* ── inside the compute shaders ──────────────────────────────── */

  private box(i: THREE.Node<'int'>) {
    const row = (k: number) => this.boxRows.element(i.mul(4).add(k)) as unknown as THREE.Node<'vec4'>;
    const [c, x, y, v] = [row(0), row(1), row(2), row(3)];
    return { centre: c.xyz, radius: c.w, x: x.xyz, y: y.xyz, z: cross(x.xyz, y.xyz), half: vec3(x.w, y.w, v.w), velocity: v.xyz };
  }

  /** Height of whatever stands under (or above) a point: decks, shell, chamfer, pedestal, the floor past the edge. */
  private readonly height = Fn(([p]: [V3]) => {
    const ax = abs(p.x);
    const r = length(p.xz.sub(vec3(PEDESTAL.x, PEDESTAL.z, 0).xy));
    const deck = step(1.72, ax).mul(step(ax, 7.62)).mul(step(abs(p.z), 2.42));
    const chamfer = clamp(p.z.sub(TABLE.chamferZ).div(TABLE.maxZ - TABLE.chamferZ), 0, 1).mul(TABLE.chamferDrop);
    const top = select(r.lessThan(DISC_R), float(PEDESTAL.discTopY), select(r.lessThan(PEDESTAL.baseR + 0.05), float(STEP_TOP), deck.mul(PANEL_TOP - SHELL_TOP).add(SHELL_TOP).sub(chamfer)));
    const on = ax.lessThan(TABLE.maxX).and(p.z.greaterThan(TABLE.minZ)).and(p.z.lessThan(TABLE.maxZ));
    return select(on, top, float(TABLE.floorY));
  }) as unknown as (p: V3) => Float;

  /**
   * Keeps `body`, which came from `from`, out of the table and of the slabs. What was already inside something (an
   * effect born in the stone) is left to come out of it. Returns the way out of the surface touched (0 if none).
   */
  collide(from: V3, body: Body, { reach, bounce, slide, elapsed = this.dt, lands }: Touch): Var3 {
    const { position: p, velocity: v } = body;
    const out = vec3(0).toVar();
    const push = (n: V3, surface: V3 | null, glass?: Float) => {
      const rel = surface ? v.sub(surface).toVar() : v;
      const into = dot(rel, n).toVar();
      If(into.lessThan(0), () => {
        const along = rel.sub(n.mul(into));
        // a slow landing does not bounce (it would never lie still): it rubs along the surface until it stops
        const hard = step(0.35, into.negate()).toVar();
        // Polished glass loses less tangential speed than the metal back and bezel.
        const kept = glass ? mix(slide, 1, glass.mul(0.25)) : slide;
        const restitution = glass ? bounce.mul(mix(0.94, 1.1, glass)) : bounce;
        const back = into.negate().mul(restitution).mul(hard);
        const next = along.mul(mix(exp(elapsed.mul(-9)), kept, hard)).add(n.mul(back));
        v.assign(surface ? next.add(surface) : next);
        out.assign(n);
      });
    };
    // Test the whole flight, even when both ends are outside. Only the earliest slab can deflect it.
    const travel = p.sub(from).toVar();
    const middle = from.add(travel.mul(0.5)).toVar();
    const span = length(travel).mul(0.5).add(reach.mul(Math.sqrt(3))).toVar();
    const best = float(2).toVar();
    const normal = vec3(0).toVar();
    const surface = vec3(0).toVar();
    const glass = float(0).toVar();
    const separation = float(0).toVar();
    Loop(this.boxCount, ({ i }: { readonly i: THREE.Node<'int'> }) => {
      const b = this.box(i);
      const rel = middle.sub(b.centre).toVar();
      const bound = span.add(b.radius).toVar();
      If(dot(rel, rel).lessThanEqual(bound.mul(bound)), () => {
        const x = b.x.toVar();
        const y = b.y.toVar();
        const z = b.z.toVar();
        const local = (d: V3) => vec3(dot(d, x), dot(d, y), dot(d, z));
        const d = local(travel.sub(b.velocity.mul(elapsed))).toVar();
        const size = b.half.mul(vec3(1, 1, (FRONT + BACK) / SLAB.D)).add(reach).toVar();
        const offset = b.half.z.mul((FRONT - BACK) / SLAB.D);
        const start = local(p.sub(b.centre)).sub(d).sub(vec3(0, 0, offset)).toVar();
        // Intersect the interval between each pair of planes in the moving slab's frame.
        // Orient all three axes towards the incident side and keep parallel rays finite.
        const side = step(vec3(0), d).mul(-2).add(1).toVar();
        const inv = vec3(1).div(abs(d).max(vec3(1e-7))).toVar();
        const oriented = start.mul(side).toVar();
        const gap = oriented.sub(size).toVar();
        const near = gap.mul(inv).toVar();
        const far = oriented.add(size).mul(inv).toVar();
        const t = max(0, max(near.z, max(near.x, near.y))).toVar();
        const end = min(1, min(far.z, min(far.x, far.y)));
        If(t.lessThan(best).and(t.lessThanEqual(end)), () => {
          // Exactly one entry normal even at a corner. Prefer the broad face on a tie.
          const face = step(max(near.x, near.y), near.z).toVar();
          const edge = step(near.y, near.x).mul(float(1).sub(face)).toVar();
          const axis = vec3(edge, float(1).sub(face).sub(edge), face).toVar();
          const depth = dot(gap, axis).negate().toVar();
          // A rotating splinter can grow slightly into the surface. Let anything born deeper escape.
          If(depth.lessThan(0.02).and(dot(abs(d), axis).greaterThan(1e-7)), () => {
            const hit = start.add(d.mul(t));
            const paneX = b.half.x.mul(1 - 2 * GLASS_INSET / SLAB.W);
            const paneY = b.half.y.mul(1 - 2 * GLASS_INSET / SLAB.H);
            const n = axis.mul(side).toVar();
            glass.assign(n.z.max(0).mul(step(abs(hit.x), paneX)).mul(step(abs(hit.y), paneY)));
            normal.assign(x.mul(n.x).add(y.mul(n.y)).add(z.mul(n.z)));
            surface.assign(b.velocity);
            separation.assign(max(0, depth).add(0.0002));
            best.assign(t);
          });
        });
      });
    });
    If(best.lessThanEqual(1), () => {
      push(normal, surface, glass);
      p.assign(from.add(travel.mul(best)).add(normal.mul(separation)));
      p.addAssign(v.mul(float(1).sub(best).mul(elapsed)));
    });
    // the table, as a height under each point
    const ground = this.height(p).toVar();
    const step0 = this.height(from).toVar();
    const deep = ground.sub(p.y.sub(reach)).toVar();
    const below = deep.greaterThan(0).and(from.y.greaterThan(step0.sub(0.04)));
    If(lands ? below.and(lands.greaterThan(0.5)) : below, () => {
      If(ground.sub(step0).greaterThan(0.05).and(deep.greaterThan(0.06)), () => {
        // the side of the pedestal
        const flat = p.xz.sub(vec3(PEDESTAL.x, PEDESTAL.z, 0).xy).toVar();
        p.x.assign(from.x);
        p.z.assign(from.z);
        push(normalize(vec3(flat.x, 0, flat.y)), null);
      }).Else(() => {
        p.y.addAssign(deep);
        const slope = step(TABLE.chamferZ, p.z).mul(step(p.z, TABLE.maxZ)).mul(step(abs(p.x), TABLE.maxX));
        push(normalize(vec3(0, 1, slope)), null);
      });
    });
    return out;
  }

  /**
   * Adds the blows and the pulls felt at the body's place to its speed: `blow` and `pull` say how much of them it
   * takes, `lift` 1 that it hops when it lies on the table, `elder` how old it is (a blow spares what it throws
   * itself: those bursts already have the speed they were given).
   */
  stir(body: Body, { blow, pull, lift, elder }: { blow: Float; pull: Float; lift: number; elder: Float }): void {
    const { position: p, velocity: v } = body;
    const taken = blow.mul(step(0.03, elder)).toVar();
    const row = (k: THREE.Node<'int'>) => this.forceRows.element(k) as unknown as THREE.Node<'vec4'>;
    Loop(this.gustCount, ({ i }: { readonly i: THREE.Node<'int'> }) => {
      const at = row(i.mul(2));
      const d = p.sub(at.xyz).toVar();
      const far = length(d).toVar();
      const felt = float(1).sub(far.div(at.w)).max(0).pow(1.5).mul(row(i.mul(2).add(1)).x).mul(taken).toVar();
      v.addAssign(d.div(max(far, 0.05)).mul(felt));
      if (lift) v.y.addAssign(felt.mul(0.55 * lift));
    });
    Loop(this.wellCount, ({ i }: { readonly i: THREE.Node<'int'> }) => {
      const k = int(GUSTS).add(i).mul(2);
      const at = row(k);
      const how = row(k.add(1));
      const d = at.xyz.sub(p).toVar();
      const far = length(d).toVar();
      const felt = float(1).sub(far.div(at.w)).max(0).mul(pull).toVar();
      const dir = d.div(max(far, 0.08)).toVar();
      const turn = cross(vec3(0, 1, 0), dir);
      v.addAssign(dir.add(turn.mul(how.y)).mul(felt.mul(how.x).mul(this.dt)));
      // near the centre the pull wins over the speed it has given: things arrive instead of orbiting for ever
      v.mulAssign(exp(felt.mul(felt).mul(-4).mul(this.dt)));
    });
  }

  /** The air around a point: slow eddies, and the wake of the slabs that fly past. */
  air(p: V3, seed: Float): V3 {
    // Arnold-Beltrami-Childress flow, in two sizes: it swirls and never gathers or thins out what it carries
    const eddy = (q: V3) => vec3(sin(q.z).add(cos(q.y)), sin(q.x).add(cos(q.z)), sin(q.y).add(cos(q.x)));
    const t = this.clock;
    const slow = eddy(p.mul(1.5).add(vec3(t.mul(0.35), t.mul(-0.2), seed.mul(1.3))));
    const fine = eddy(p.yzx.mul(4.3).add(vec3(seed.mul(2.1), t.mul(0.9), t.mul(-0.7))));
    const flow = slow.mul(0.34).add(fine.mul(0.16)).toVar();
    // Sample the shared wake once instead of testing every slab for each smoke particle.
    if (this.flow) return flow.add(this.flow.sample(p).xyz) as V3;
    Loop(this.boxCount, ({ i }: { readonly i: THREE.Node<'int'> }) => {
      const b = this.box(i);
      const d = p.sub(b.centre).toVar();
      const off = max(abs(vec3(dot(d, b.x), dot(d, b.y), dot(d, b.z))).sub(b.half), vec3(0));
      flow.addAssign(b.velocity.mul(exp(length(off).mul(-5)).mul(0.6)));
    });
    return flow as V3;
  }
}
