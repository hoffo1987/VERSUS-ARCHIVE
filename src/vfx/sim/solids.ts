import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  attribute,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  hash,
  instanceIndex,
  instancedArray,
  interleavedGradientNoise,
  length,
  luminance,
  min,
  mix,
  mx_noise_float,
  normalize,
  output,
  positionPrevious,
  positionViewDirection,
  renderGroup,
  screenCoordinate,
  select,
  sign,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  uniform,
  uint,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import { renews } from '../../engine/Temporal';
import type { BurstOptions, Matter } from '../particles';
import { Births, Ring, slotOf, type Float, type UInt, type V3, type V4 } from './bursts';
import type { ParticleWorld } from './world';

/**
 * Solid fragments: chips of stone, splinters of glass, shavings of metal. Each is a small irregular prism of its
 * own (the vertex stage cuts it from six corners drawn by lot), lit by the lamps of the vault like everything else,
 * with a shadow. The GPU moves them as rigid bodies of a simple kind: they tumble, bounce on the table and off the
 * slabs, fall flat, lie there a moment and go. A blow makes the ones on the table hop.
 */

const MATTER: Record<Matter, number> = { stone: 0, glass: 1, metal: 2, print: 3 };
/** Share of the speed given back by the table, by matter. */
const BOUNCE = [0.3, 0.42, 0.48, 0.25] as const;
/** Thickness over width, from and to. */
const THICK = [
  [0.4, 0.95],
  [0.07, 0.14],
  [0.1, 0.3],
  [0.05, 0.09],
] as const;
/** Weight from which a fragment lands; the lighter ones float, and leave when their time is up. */
const LANDS = 0.8;
/** Seconds a fragment stays where it fell, at most. */
const LINGER = 2.4;
const CORNERS = 6;

const thickness = (end: 0 | 1) => THICK.map((t) => t[end]) as unknown as readonly [number, number, number, number];

type Q = V4;
const rotate = (q: Q, v: V3): V3 => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2)) as V3;
/** `q` after turning at `w` radians per second for `h` seconds. */
const turned = (q: Q, w: V3, h: Float): Q => {
  const half = w.mul(h).mul(0.5);
  return normalize(q.add(vec4(half.mul(q.w).add(cross(half, q.xyz)), dot(half, q.xyz).negate()))) as Q;
};
const byMatter = (m: Float, v: readonly [number, number, number, number]): Float =>
  select(m.lessThan(0.5), float(v[0]), select(m.lessThan(1.5), float(v[1]), select(m.lessThan(2.5), float(v[2]), float(v[3])))) as Float;

/**
 * The prism every fragment is cut from: twenty triangles, each vertex carrying the numbers of its triangle's three
 * corners (its own first), so that the shader can place them and find the flat face they make.
 */
function prism(): THREE.BufferGeometry {
  const ids: number[] = [];
  const face = (a: number, b: number, c: number) => ids.push(a, b, c, b, c, a, c, a, b);
  const top = (k: number) => CORNERS + (k % CORNERS);
  for (let k = 1; k < CORNERS - 1; k++) {
    face(0, k, k + 1);
    face(top(0), top(k + 1), top(k));
  }
  for (let k = 0; k < CORNERS; k++) {
    const next = (k + 1) % CORNERS;
    face(k, top(k), top(next));
    face(k, top(next), next);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('corners', new THREE.Float32BufferAttribute(ids, 3));
  // never read (the corners are placed by the shader), but three counts the vertices on it
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(ids.length), 3));
  return g;
}

type Built = { needsPreviousData(): boolean };
const withBuilder = Fn as unknown as (build: (b: Built) => THREE.Node) => () => THREE.Node;

export class SolidFragments {
  readonly mesh: THREE.Mesh;
  private readonly ring: Ring;
  private readonly births = new Births();
  private readonly first = uniform(0, 'uint');
  private readonly drawn = uniform(0, 'uint').setGroup(renderGroup);
  private readonly elapsed = uniform(0).setGroup(renderGroup);
  private readonly spawn: THREE.ComputeNode;
  private readonly move: THREE.ComputeNode;

  /** `clear`: the ones made of glass, drawn after the solid things of the room and through which it shows. */
  constructor(capacity: number, world: ParticleWorld, clear: boolean) {
    this.ring = new Ring(capacity);
    const buffer = () => {
      const b = instancedArray(capacity, 'vec4');
      return (i: UInt) => b.element(i) as unknown as V4;
    };
    const place = buffer(); // position, age (negative: not born yet)
    const speed = buffer(); // velocity, life
    const pose = buffer(); // orientation
    const twist = buffer(); // angular velocity, width
    const look = buffer(); // rgb, glow
    const body = buffer(); // gravity, drag, matter, thickness

    this.spawn = Fn(() => {
      const b = this.births.newborn(instanceIndex);
      const i = slotOf(this.births.start, instanceIndex, capacity).toVar();
      place(i).assign(vec4(b.position, b.delay.negate()));
      speed(i).assign(vec4(b.velocity, b.life.add(b.linger.mul(b.dice(18).mul(0.6).add(0.4)))));
      const a = b.dice(19).mul(Math.PI * 2);
      const c = b.dice(20).mul(Math.PI * 2);
      const r = b.dice(21).toVar();
      const r1 = float(1).sub(r).sqrt();
      pose(i).assign(vec4(r1.mul(sin(a)), r1.mul(cos(a)), r.sqrt().mul(sin(c)), r.sqrt().mul(cos(c))));
      // many chips, few blocks: a thing that breaks gives small pieces above all
      const width = mix(b.sizes.x.mul(0.5), b.sizes.y, b.dice(22).pow(2.4));
      twist(i).assign(vec4(b.anywhere(23).mul(b.dice(25).mul(10).add(3).add(b.spin.abs().mul(0.5))), width));
      look(i).assign(vec4(b.color, b.intensity));
      const thick = mix(byMatter(b.type, thickness(0)), byMatter(b.type, thickness(1)), b.dice(26));
      body(i).assign(vec4(b.gravity, b.drag, b.type, thick));
    })().compute(capacity);

    this.move = Fn(() => {
      const i = slotOf(this.first, instanceIndex, capacity).toVar();
      const was = place(i).toVar();
      const flying = speed(i).toVar();
      const age = was.w.add(world.dt).toVar();
      If(age.greaterThan(0).and(was.w.lessThan(flying.w)), () => {
        const h = min(world.dt, age).toVar();
        const how = body(i).toVar();
        const spin = twist(i).toVar();
        const q = pose(i).toVar();
        const position = was.xyz.toVar();
        const velocity = flying.xyz.toVar();
        const turn = spin.xyz.toVar();
        velocity.y.subAssign(how.x.mul(h));
        world.stir({ position, velocity }, { blow: float(1), pull: float(1), lift: 1, elder: was.w });
        velocity.mulAssign(exp(how.y.mul(h).negate()));
        position.addAssign(velocity.mul(h));
        q.assign(turned(q, turn, h));
        // how far it reaches down depends on how it lies: a splinter on its edge stands taller than a flat one
        const axis = rotate(q, vec3(0, 1, 0)).toVar();
        const half = spin.w.mul(0.5);
        const reach = half.mul(how.w.mul(axis.y.abs()).add(float(1).sub(axis.y.mul(axis.y)).max(0).sqrt().mul(0.75))).toVar();
        If(how.x.greaterThan(LANDS), () => {
          const before = velocity.toVar();
          const n = world.collide(was.xyz as V3, { position, velocity }, {
            elapsed: h as Float, reach: reach as Float, bounce: byMatter(how.z, BOUNCE), slide: float(0.7),
          });
          If(dot(n, n).greaterThan(0.1), () => {
            // the hit makes it roll the way it was going; then its widest face pulls it flat
            const hit = length(velocity.sub(before)).toVar();
            const roll = cross(n, before).div(half.max(0.012)).mul(0.22);
            turn.assign(mix(turn, roll, min(hit.mul(0.35), 0.8)));
            const flat = cross(axis, n.mul(sign(dot(axis, n).add(1e-4)))).toVar();
            turn.addAssign(flat.mul(h).mul(160));
            turn.mulAssign(exp(h.mul(-14)));
          });
        });
        place(i).assign(vec4(position, age));
        speed(i).assign(vec4(velocity, flying.w));
        twist(i).assign(vec4(turn, spin.w));
        pose(i).assign(q);
      }).Else(() => {
        place(i).w.assign(age);
      });
    })().compute(capacity);

    /* ── the mesh ─────────────────────────────────────────────── */
    const i = slotOf(this.drawn, instanceIndex, capacity);
    const matter = body(i).z;
    const seed = i.mul(uint(64));
    const corners = attribute('corners', 'vec3') as unknown as V3;
    /** place of one of the twelve corners, before the fragment is turned */
    const corner = (id: Float): V3 => {
      const top = step(CORNERS - 0.5, id);
      const k = id.sub(top.mul(CORNERS));
      const die = (n: number) => hash(seed.add(uint(id).mul(uint(3))).add(uint(n)));
      const a = k.add(die(0).sub(0.5).mul(0.7)).div(CORNERS).mul(Math.PI * 2);
      // glass breaks along straight lines: its two faces match. Stone has none.
      const twin = hash(seed.add(uint(k).mul(uint(3))).add(uint(40)));
      const r = mix(die(1), twin, step(0.5, matter)).mul(0.5).add(0.55).mul(top.mul(step(matter, 0.5)).mul(-0.25).add(1));
      const long = mix(0.7, 1.5, hash(seed.add(uint(60)))).toVar();
      const y = top.mul(2).sub(1).mul(body(i).w).mul(die(2).mul(step(matter, 0.5)).mul(-0.5).add(1));
      return vec3(cos(a).mul(r).mul(long), y, sin(a).mul(r).div(long)) as V3;
    };
    const age = place(i).w;
    const life = speed(i).w;
    // whole at once, and at the end it shrinks to nothing: a solid thing cannot fade
    const whole = smoothstep(0, 0.04, age).mul(float(1).sub(smoothstep(life.sub(0.4), life, age)));
    const normal = varying(vec3(0), 'vFragmentNormal');
    const material = new THREE.MeshStandardNodeMaterial({ name: clear ? 'glass-fragments' : 'solid-fragments' });
    material.positionNode = withBuilder((builder) => {
      const p = corner(corners.x as Float).toVar();
      const q = pose(i).toVar();
      normal.assign(rotate(q, normalize(cross(corner(corners.y as Float).sub(p), corner(corners.z as Float).sub(p))) as V3));
      const scale = twist(i).w.mul(0.5).mul(whole).toVar();
      const centre = place(i).xyz.toVar();
      if (builder.needsPreviousData()) {
        const before = turned(q, twist(i).xyz.negate() as V3, this.elapsed as unknown as Float);
        positionPrevious.assign(centre.sub(speed(i).xyz.mul(this.elapsed)).add(rotate(before, p).mul(scale)));
      }
      return centre.add(rotate(q, p).mul(scale));
    })() as V3;
    material.normalNode = transformNormalToView(normalize(normal));
    const tint = varying(look(i)) as unknown as V4;
    if (clear) {
      // a splinter of crystal: clear face on, filled with its own light edge on; a highlight hides what is behind it
      const edge = float(1).sub(abs(dot(transformNormalToView(normalize(normal)), positionViewDirection))).pow(2.5).toVar();
      material.transparent = true;
      material.depthWrite = false;
      // what it passes in front of is new at each frame, and has no motion of its own to say so
      renews(material, varying(smoothstep(0.15, 0.6, length(speed(i).xyz).add(length(twist(i).xyz).mul(twist(i).w)))) as unknown as Float);
      material.colorNode = tint.xyz.mul(0.85);
      material.roughnessNode = float(0.06);
      material.metalnessNode = float(0.55);
      material.emissiveNode = tint.xyz.mul(tint.w).mul(edge.mul(0.75).add(0.06));
      material.opacityNode = edge.mul(0.7).add(0.22);
      material.outputNode = vec4(output.rgb, clamp(output.a.add(luminance(output.rgb).mul(0.28)), 0, 1));
      // it stops less than half of the light
      material.maskShadowNode = interleavedGradientNoise(screenCoordinate.xy).lessThan(0.4);
    } else {
      const kind = varying(matter) as unknown as Float;
      const isPrint = step(2.5, kind).toVar();
      const isMetal = step(1.5, kind).sub(isPrint).toVar();
      const own = varying(corner(corners.x as Float)) as unknown as V3;
      const grain = mx_noise_float(own.mul(2.6).add(varying(hash(seed)).mul(90))).mul(0.5).add(0.5);
      const isStone = float(1).sub(isMetal).sub(isPrint);
      material.colorNode = tint.xyz.mul(mix(float(1), grain.mul(0.7).add(0.5), isStone));
      material.roughnessNode = mix(float(0.3), float(0.9), isStone);
      material.metalnessNode = isMetal;
      // a piece of a portrait keeps the light the portrait had on the slab
      material.emissiveNode = tint.xyz.mul(isPrint.mul(tint.w).mul(0.55));
    }

    this.mesh = new THREE.Mesh(prism(), material);
    (this.mesh as THREE.Mesh & { count: number }).count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.name = material.name;
  }

  burst(o: BurstOptions, count: number, matter: Matter): void {
    this.births.push(o, { count, type: MATTER[matter], flag: 0, linger: (o.gravity ?? 0) > LANDS ? (o.linger ?? LINGER) : 0 });
  }

  prepare(now: number, dt: number, work: THREE.ComputeNode[]): void {
    this.ring.retire(now);
    const born = this.births.send(this.ring, now);
    const { live, first } = this.ring;
    this.spawn.count = born;
    this.move.count = live;
    this.first.value = this.drawn.value = first;
    this.elapsed.value = dt;
    (this.mesh as THREE.Mesh & { count: number }).count = live;
    if (born) work.push(this.spawn);
    if (live) work.push(this.move);
  }

  get shaders(): THREE.ComputeNode[] {
    return [this.spawn, this.move];
  }

  clear(): void {
    this.ring.clear();
    this.births.clear();
    (this.mesh as THREE.Mesh & { count: number }).count = 0;
  }
}
