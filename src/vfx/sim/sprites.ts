import * as THREE from 'three/webgpu';
import { Fn, If, dot, exp, float, hash, instanceIndex, instancedArray, min, renderGroup, select, step, uniform, varying, vec3, vec4 } from 'three/tsl';
import { SHAPE_ID, spriteMaterial, type BurstOptions, type ParticleShape } from '../particles';
import { Births, Ring, slotOf, type Float, type V3, type V4 } from './bursts';
import type { ParticleWorld } from './world';

/** Shapes that fall on the table and bounce, when they have a weight. */
const HARD: ReadonlySet<ParticleShape> = new Set(['dot', 'spark', 'ember', 'shard', 'square']);
/** Weight (downward acceleration) from which a particle can land on something. */
const LANDS = 0.8;
/** A fast, weightless tracer can still cross the glass. Slower decorative streaks remain free. */
const TRACER_SPEED = 4;
/** How much of the air's motion each shape takes; the others are signs of light, which no wind moves. */
const AIRY: Partial<Record<ParticleShape, number>> = { smoke: 0.4, ember: 0.65, feather: 0.8 };
const AIR_GRIP = 5;
/** A streak has no spin of its own: one number holds either, streaks from here up. */
const STREAK = 1000;

const F32 = (n: THREE.Node): Float => n as Float;

/**
 * The sprites of one blend, moved by the GPU. In free flight they go exactly where `ParticlePool`'s formula would
 * take them: every burst of the game was set by eye on that. The speed is kept in two parts for this, the throw
 * (which the air slows down) and the fall (which it does not), joined at the first bounce.
 */
export class SimulatedSprites {
  readonly sprite: THREE.Sprite;
  private readonly ring: Ring;
  private readonly births = new Births();
  private readonly first = uniform(0, 'uint');
  private readonly drawn = uniform(0, 'uint').setGroup(renderGroup);
  private readonly spawn: THREE.ComputeNode;
  private readonly move: THREE.ComputeNode;

  constructor(capacity: number, blend: 'add' | 'alpha', world: ParticleWorld) {
    this.ring = new Ring(capacity);
    const buffer = () => {
      const b = instancedArray(capacity, 'vec4');
      return (i: THREE.Node<'uint'>) => b.element(i) as unknown as V4;
    };
    const place = buffer(); // position, age (negative: not born yet)
    const throwV = buffer(); // velocity of the throw, life
    const look = buffer(); // rgb, size
    const body = buffer(); // gravity, drag, shape (+ 16: lands), end scale
    const extra = buffer(); // spin or STREAK + stretch, seconds of fall, intensity, hot

    this.spawn = Fn(() => {
      const b = this.births.newborn(instanceIndex);
      const i = slotOf(this.births.start, instanceIndex, capacity).toVar();
      place(i).assign(vec4(b.position, b.delay.negate()));
      throwV(i).assign(vec4(b.velocity, b.life));
      look(i).assign(vec4(b.color, b.size));
      body(i).assign(vec4(b.gravity, b.drag, b.type.add(b.flag.mul(16)), b.endScale));
      extra(i).assign(vec4(select(b.stretch.greaterThan(0), b.stretch.add(STREAK), b.spin), 0, b.intensity, b.hot));
    })().compute(capacity);

    this.move = Fn(() => {
      const i = slotOf(this.first, instanceIndex, capacity).toVar();
      const was = place(i).toVar();
      const thrown = throwV(i).toVar();
      const life = thrown.w;
      const age = was.w.add(world.dt).toVar();
      If(age.greaterThan(0).and(was.w.lessThan(life)), () => {
        const h = min(world.dt, age).toVar();
        const how = body(i).toVar();
        const fall = extra(i).y.toVar();
        const lands = step(16, how.z).toVar();
        const type = how.z.sub(lands.mul(16)).toVar();
        const is = (s: ParticleShape) => step(type.sub(SHAPE_ID[s]).abs(), 0.5);
        const position = was.xyz.toVar();
        const velocity = thrown.xyz.toVar();
        const airy = (Object.entries(AIRY) as [ParticleShape, number][]).reduce<Float>((sum, [s, k]) => F32(sum.add(is(s).mul(k))), float(0)).toVar();
        const sign = is('star').add(is('ring'));
        world.stir({ position, velocity }, { blow: F32(airy.max(lands.mul(0.5))), pull: F32(float(1).sub(sign)), lift: 0, elder: was.w });
        If(airy.greaterThan(0), () => {
          velocity.addAssign(world.air(position, hash(i)).mul(airy.mul(AIR_GRIP).mul(h)));
        });
        const drag = how.y.max(0.001).toVar();
        const kept = exp(drag.mul(h).negate()).toVar();
        position.addAssign(velocity.mul(float(1).sub(kept).div(drag)));
        const fallen = fall.add(h).toVar();
        position.y.subAssign(how.x.mul(fallen.mul(fallen).sub(fall.mul(fall))).mul(0.5));
        velocity.mulAssign(kept);
        const spark = is('spark').toVar();
        const tracer = spark.greaterThan(0.5).and(dot(velocity, velocity).greaterThanEqual(TRACER_SPEED ** 2));
        If(lands.greaterThan(0.5).or(tracer), () => {
          const total = velocity.sub(vec3(0, how.x.mul(fallen), 0)).toVar();
          const incoming = total.toVar();
          const reach = look(i).w.mul(0.3);
          const out = world.collide(was.xyz as V3, { position, velocity: total }, {
            elapsed: F32(h), lands: F32(lands), reach: F32(reach),
            bounce: F32(spark.mul(0.14).add(0.3)), slide: F32(spark.mul(0.1).add(0.68)),
          });
          If(dot(out, out).greaterThan(0.1), () => {
            velocity.assign(total);
            fallen.assign(0);
            // Charge a hit once, not every frame the spark slides across a surface.
            const impact = step(0.35, dot(total.sub(incoming), out));
            age.addAssign(life.sub(age).max(0).mul(0.1).mul(impact));
          });
        });
        throwV(i).assign(vec4(velocity, life));
        extra(i).y.assign(fallen);
        was.assign(vec4(position, age));
      }).Else(() => {
        was.w.assign(age);
      });
      place(i).assign(was);
    })().compute(capacity);

    // the sprite reads its particle in the vertex stage and hands the pixels what they need
    const i = slotOf(this.drawn, instanceIndex, capacity);
    const [at, thrown, color, how, more] = [place(i), throwV(i), look(i), body(i), extra(i)];
    const age = at.w;
    const alive = step(0, age).mul(step(age, thrown.w));
    const isStreak = step(STREAK, more.x);
    const flat = (n: THREE.Node) => varying(n) as unknown as Float;
    const material = spriteMaterial(blend, {
      position: at.xyz as V3,
      velocity: thrown.xyz.sub(vec3(0, how.x.mul(more.y), 0)) as V3,
      age: flat(age),
      t: flat(age.div(thrown.w.max(0.001))),
      alive: flat(alive),
      color: varying(color.xyz) as unknown as V3,
      size: color.w,
      shape: flat(how.z.sub(step(16, how.z).mul(16))),
      endScale: how.w,
      spin: F32(more.x.mul(float(1).sub(isStreak))),
      stretch: F32(more.x.sub(STREAK).mul(isStreak)),
      intensity: flat(more.z),
      hot: flat(more.w),
      seed: flat(hash(i.mul(7).add(3))),
    });
    this.sprite = new THREE.Sprite(material);
    this.sprite.count = 0;
    this.sprite.frustumCulled = false;
    this.sprite.renderOrder = blend === 'add' ? 22 : 21;
    this.sprite.name = `particles-${blend}`;
  }

  burst(o: BurstOptions, count: number): void {
    const shape = o.shape ?? 'dot';
    this.births.push(o, { count, type: SHAPE_ID[shape], flag: (o.gravity ?? 0) >= LANDS && HARD.has(shape) ? 1 : 0 });
  }

  /** What the GPU has to run for this step: the births, then the motion of the living. */
  prepare(now: number, work: THREE.ComputeNode[]): void {
    this.ring.retire(now);
    const born = this.births.send(this.ring, now);
    const { live, first } = this.ring;
    this.spawn.count = born;
    this.move.count = live;
    this.first.value = this.drawn.value = first;
    this.sprite.count = live;
    if (born) work.push(this.spawn);
    if (live) work.push(this.move);
  }

  /** Both shaders, for the boot to compile. */
  get shaders(): THREE.ComputeNode[] {
    return [this.spawn, this.move];
  }

  clear(): void {
    this.ring.clear();
    this.births.clear();
    this.sprite.count = 0;
  }
}
