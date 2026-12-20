import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  exp,
  max,
  min,
  abs,
  sin,
  atan,
  length,
  smoothstep,
  step,
  select,
  hash,
  instanceIndex,
  instancedBufferAttribute,
  modelViewMatrix,
  vec4,
  mx_noise_float,
} from 'three/tsl';

/**
 * Particles, as the choreography sees them: a burst described once (`BurstOptions`), drawn as camera-facing
 * sprites in one of nine procedural shapes.
 *
 * Two engines carry them out, with the same look (`spriteMaterial`) and the same free flight:
 *  - on a computer with WebGPU, `sim/`: every particle is a body the GPU moves frame by frame, so sparks bounce on
 *    the table and on the slabs, smoke drifts, and stone or glass are solid fragments;
 *  - elsewhere (phones, WebGL2), `ParticlePool` below: one formula of the time since birth, nothing to simulate and
 *    nothing to collide with.
 */

export type ParticleShape = 'dot' | 'spark' | 'shard' | 'smoke' | 'ring' | 'star' | 'square' | 'feather' | 'ember';

export const SHAPE_ID: Record<ParticleShape, number> = {
  dot: 0,
  spark: 1,
  shard: 2,
  smoke: 3,
  ring: 4,
  star: 5,
  square: 6,
  feather: 7,
  ember: 8,
};

/** Raw per-particle record (all values already resolved, world space). */
export interface ParticleRecord {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds. */
  life: number;
  r: number;
  g: number;
  b: number;
  /** World units (sprite height). */
  size: number;
  /** Size multiplier reached at end of life. */
  endScale: number;
  /** Downward acceleration (negative = rises, e.g. smoke/embers). */
  gravity: number;
  /** Exponential velocity damping per second. */
  drag: number;
  shape: ParticleShape;
  /** Radians per second. */
  spin: number;
  /** Velocity-aligned elongation (0 = round sprite). */
  stretch: number;
  /** Additive: HDR colour multiplier. Alpha: opacity. */
  intensity: number;
  /** 0..1 white-hot core at birth (additive sparks / embers). */
  hot: number;
  /** Seconds before the particle appears. */
  delay: number;
}

type Float = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** What the sprite shader needs to know of one particle, whoever moves it. */
export interface SpriteState {
  position: V3;
  /** World units per second (turns and stretches streaks). */
  velocity: V3;
  /** Seconds since birth. */
  age: Float;
  /** The same, as a share of its life. */
  t: Float;
  /** 1 while it lives, 0 otherwise. */
  alive: Float;
  color: V3;
  size: Float;
  shape: Float;
  endScale: Float;
  spin: Float;
  stretch: Float;
  intensity: Float;
  hot: Float;
  /** 0..1, its own for as long as it lives. */
  seed: Float;
}

/** The look of every particle sprite: size over life, streaks along the motion, the nine shapes, fade and heat. */
export function spriteMaterial(blend: 'add' | 'alpha', p: SpriteState): THREE.SpriteNodeMaterial {
  const { age, t, alive, seed } = p;
  // velocity in view space → streak orientation and length
  const vView = modelViewMatrix.mul(vec4(p.velocity, 0.0)).xy;
  const speed = length(vView);
  const streak = p.stretch.mul(speed);
  const isStreak = step(0.001, p.stretch);
  const rotStreak = atan(vView.y, vView.x);
  const rotSpin = p.spin.mul(age).add(seed.mul(6.2831));

  const pop = smoothstep(0.0, 0.06, t);
  const sizeNow = p.size.mul(float(1.0).add(p.endScale.sub(1.0).mul(t))).mul(pop.mul(0.6).add(0.4)).mul(alive);
  const scaleX = sizeNow.mul(float(1.0).add(streak.mul(isStreak)));

  const mat = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  mat.positionNode = p.position;
  mat.scaleNode = vec2(scaleX, sizeNow);
  mat.rotationNode = select(isStreak.greaterThan(0.5), rotStreak, rotSpin);

  // shape masks
  const q = uv().sub(0.5);
  const d = length(q);
  const shape = p.shape;
  const dotM = smoothstep(0.5, 0.0, d).pow(1.6);
  const sparkM = smoothstep(0.5, 0.18, d).add(smoothstep(0.16, 0.0, d)).mul(0.75);
  const shardM = smoothstep(0.5, 0.44, abs(q.x).mul(1.7).add(abs(q.y)));
  const n = mx_noise_float(vec3(q.mul(4.0), seed.mul(17.0).add(age.mul(0.6))));
  const smokeM = smoothstep(0.5, 0.05, d).mul(n.mul(0.45).add(0.65));
  const ringM = smoothstep(0.07, 0.0, abs(d.sub(0.36))).mul(smoothstep(0.5, 0.42, d));
  const cross = min(abs(q.x), abs(q.y));
  const starM = smoothstep(0.06, 0.0, cross).mul(smoothstep(0.5, 0.0, d)).add(smoothstep(0.18, 0.0, d)).min(1.0);
  const squareM = step(max(abs(q.x), abs(q.y)), 0.42);
  const fq = vec2(q.x.mul(2.8), q.y);
  const featherM = smoothstep(0.5, 0.4, length(fq)).mul(smoothstep(0.0, 0.03, abs(q.x)).mul(0.5).add(0.5));
  const flicker = sin(age.mul(31.0).add(seed.mul(40.0))).mul(0.3).add(0.7);
  const emberM = dotM.mul(flicker);

  const pick = (id: number) => step(abs(shape.sub(id)), 0.5);
  const mask = dotM
    .mul(pick(0))
    .add(sparkM.mul(pick(1)))
    .add(shardM.mul(pick(2)))
    .add(smokeM.mul(pick(3)))
    .add(ringM.mul(pick(4)))
    .add(starM.mul(pick(5)))
    .add(squareM.mul(pick(6)))
    .add(featherM.mul(pick(7)))
    .add(emberM.mul(pick(8)));

  const fade = smoothstep(0.0, 0.05, t).mul(float(1.0).sub(t).pow(1.35)).mul(alive);
  const heat = p.hot.mul(float(1.0).sub(smoothstep(0.0, 0.35, t)));
  const rgb = p.color.add(vec3(heat, heat, heat).mul(1.4));
  if (blend === 'add') {
    mat.colorNode = rgb.mul(p.intensity);
    mat.opacityNode = mask.mul(fade);
  } else {
    mat.colorNode = rgb;
    mat.opacityNode = mask.mul(fade).mul(p.intensity);
  }
  return mat;
}

/**
 * Analytic pool: one instanced sprite. Every particle is fully described by the attributes written once at spawn
 * (origin, birth, velocity, life, colour, size, gravity, drag, shape…); the vertex stage works out where it is
 * from `simTime - birth`, so the only per-frame work is uploading the slots written since the last frame.
 */
export class ParticlePool {
  readonly sprite: THREE.Sprite;
  readonly capacity: number;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly arrays: Float32Array[];
  private cursor = 0;
  private drawEnd = 0;
  private dirtyFrom = -1;
  private dirtyCount = 0;
  private readonly simTime: THREE.UniformNode<'float', number>;

  constructor(capacity: number, blend: 'add' | 'alpha', simTime: THREE.UniformNode<'float', number>) {
    this.capacity = capacity;
    this.simTime = simTime;
    this.arrays = [0, 1, 2, 3, 4].map(() => new Float32Array(capacity * 4));
    // birth far in the past → every slot starts dead
    for (let i = 0; i < capacity; i++) {
      this.arrays[0]![i * 4 + 3] = -1e6;
      this.arrays[1]![i * 4 + 3] = 1;
    }
    this.attrs = this.arrays.map((a) => {
      const attr = new THREE.InstancedBufferAttribute(a, 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      return attr;
    });

    const [aA, aB, aC, aD, aE] = this.attrs.map((a) => instancedBufferAttribute<'vec4'>(a, 'vec4'));
    const A = aA!; // origin.xyz, birth
    const B = aB!; // velocity.xyz, life
    const C = aC!; // rgb, size
    const D = aD!; // gravity, drag, shape, endScale
    const E = aE!; // spin, stretch, intensity, hot

    const age = simTime.sub(A.w);
    const life = max(B.w, 0.001);
    const alive = step(0.0, age).mul(step(age, life));
    const drag = max(D.y, 0.001);
    const damp = float(1.0).sub(exp(drag.negate().mul(age))).div(drag);

    const mat = spriteMaterial(blend, {
      position: A.xyz.add(B.xyz.mul(damp)).add(vec3(0.0, D.x.mul(age).mul(age).mul(-0.5), 0.0)),
      velocity: B.xyz.mul(exp(drag.negate().mul(age))).add(vec3(0.0, D.x.mul(age).negate(), 0.0)),
      age,
      t: age.div(life),
      alive,
      color: C.xyz,
      size: C.w,
      shape: D.z,
      endScale: D.w,
      spin: E.x,
      stretch: E.y,
      intensity: E.z,
      hot: E.w,
      seed: hash(float(instanceIndex).mul(7.0).add(3.0)),
    });

    this.sprite = new THREE.Sprite(mat);
    this.sprite.count = 0;
    this.sprite.frustumCulled = false;
    this.sprite.renderOrder = blend === 'add' ? 22 : 21;
    this.sprite.name = `particles-${blend}`;
  }

  /** Write one particle into the ring buffer. */
  emit(p: ParticleRecord): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.drawEnd = Math.max(this.drawEnd, i + 1);
    const o = i * 4;
    const [A, B, C, D, E] = this.arrays as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
    A[o] = p.x;
    A[o + 1] = p.y;
    A[o + 2] = p.z;
    A[o + 3] = this.simTime.value + p.delay;
    B[o] = p.vx;
    B[o + 1] = p.vy;
    B[o + 2] = p.vz;
    B[o + 3] = p.life;
    C[o] = p.r;
    C[o + 1] = p.g;
    C[o + 2] = p.b;
    C[o + 3] = p.size;
    D[o] = p.gravity;
    D[o + 1] = p.drag;
    D[o + 2] = SHAPE_ID[p.shape];
    D[o + 3] = p.endScale;
    E[o] = p.spin;
    E[o + 1] = p.stretch;
    E[o + 2] = p.intensity;
    E[o + 3] = p.hot;
    this.markDirty(i);
  }

  /** Kill every particle immediately. */
  clear(): void {
    this.drawEnd = this.sprite.count = 0;
    const A = this.arrays[0]!;
    for (let i = 0; i < this.capacity; i++) A[i * 4 + 3] = -1e6;
    this.dirtyFrom = 0;
    this.dirtyCount = this.capacity;
  }

  private markDirty(i: number): void {
    if (this.dirtyFrom < 0) {
      this.dirtyFrom = i;
      this.dirtyCount = 1;
      return;
    }
    const end = this.dirtyFrom + this.dirtyCount;
    if (i === end % this.capacity) this.dirtyCount = Math.min(this.capacity, this.dirtyCount + 1);
    else {
      // non-contiguous write (shouldn't happen with a ring cursor): flush everything
      this.dirtyFrom = 0;
      this.dirtyCount = this.capacity;
    }
  }

  /** Upload the slots written since the last frame (call once per frame). */
  flush(): void {
    // Drop only the dead suffix: slot numbers seed the rotation and determine alpha blending
    // order. Use the same float32 age as the shader, keeping delayed births and the last live frame.
    const now = Math.fround(this.simTime.value);
    while (this.drawEnd) {
      const w = this.drawEnd * 4 - 1;
      if (Math.fround(now - this.arrays[0]![w]!) <= this.arrays[1]![w]!) break;
      this.drawEnd--;
    }
    // Three uses a non-instanced draw for count 1 in WebGL. The spare slot is dead.
    this.sprite.count = this.drawEnd === 1 ? Math.min(2, this.capacity) : this.drawEnd;
    if (this.dirtyFrom < 0) return;
    const from = this.dirtyFrom;
    const count = this.dirtyCount;
    for (const attr of this.attrs) {
      // the renderer clears the ranges once it uploads them, so flushes between two renders
      // (FX Lab step mode) add up instead of dropping the earlier writes; past a few, upload it all
      if (attr.updateRanges.length > 6) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, this.capacity * 4);
      }
      if (from + count <= this.capacity) attr.addUpdateRange(from * 4, count * 4);
      else {
        attr.addUpdateRange(from * 4, (this.capacity - from) * 4);
        attr.addUpdateRange(0, (from + count - this.capacity) * 4);
      }
      attr.needsUpdate = true;
    }
    this.dirtyFrom = -1;
    this.dirtyCount = 0;
  }

  dispose(): void {
    this.sprite.removeFromParent();
    (this.sprite.material as THREE.Material).dispose();
  }
}

/* ── burst helpers ───────────────────────────────────────────────────────── */

export type Vec3In = THREE.Vector3 | readonly [number, number, number];
export type Range = number | readonly [number, number];

export interface BurstOptions {
  count: number;
  /** Spawn centre (world space). */
  at: Vec3In;
  /** Position jitter: sphere radius, or box half-extents [x, y, z]. */
  spread?: number | readonly [number, number, number];
  /** Spawn on a circle of `radius` around `at` (axis = circle normal, default 'y'). */
  ring?: { radius: Range; axis?: 'x' | 'y' | 'z' };
  /**
   * Velocity: `dir` (default up) within a `cone` half-angle (radians, Math.PI = full sphere),
   * `radial` pushes away from `at`, `swirl` adds tangential speed around the ring axis.
   */
  velocity?: { dir?: Vec3In; cone?: number; speed?: Range; radial?: Range; swirl?: Range };
  life: Range;
  size: Range;
  endScale?: number;
  color: THREE.ColorRepresentation | readonly THREE.ColorRepresentation[];
  intensity?: Range;
  gravity?: number;
  drag?: number;
  shape?: ParticleShape;
  blend?: 'add' | 'alpha';
  spin?: Range;
  stretch?: number;
  hot?: number;
  delay?: Range;
  /**
   * Computers with WebGPU: the particles are solid fragments of this matter, lit by the lamps, with a shadow, that
   * tumble and come to rest on the table. Without it, alpha `shard`s are stone (`false`: they stay sprites).
   * Elsewhere they are drawn as the `shape` says.
   */
  solid?: Matter | false;
  /** How many times `count` the GPU throws (default: 3 for solid fragments, 1 for sprites). */
  crowd?: number;
  /** Seconds a solid fragment that has landed may lie there after its `life` (default 2.4; some leave sooner). */
  linger?: number;
}

/** What a solid fragment is made of (`print`: a chip of a portrait, with some light of its own). */
export type Matter = 'stone' | 'glass' | 'metal' | 'print';

const _palette: THREE.Color[] = [];
const _center = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export function rnd(r: Range | undefined, fallback = 0): number {
  if (r === undefined) return fallback;
  if (typeof r === 'number') return r;
  return r[0] + Math.random() * (r[1] - r[0]);
}

export function toVec3(v: Vec3In, out = new THREE.Vector3()): THREE.Vector3 {
  if (v instanceof THREE.Vector3) return out.copy(v);
  return out.set(v[0], v[1], v[2]);
}

/** Random unit vector inside a cone around +Y; the burst rotates it to the requested direction. */
function coneDir(cosMax: number, out: THREE.Vector3): THREE.Vector3 {
  const z = cosMax + Math.random() * (1 - cosMax);
  const phi = Math.random() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - z * z));
  return out.set(Math.cos(phi) * s, z, Math.sin(phi) * s);
}

/** Expand directly into the analytic pool. emit() copies the record before the next particle. */
export function emitBurst(pool: ParticlePool, o: BurstOptions, count = o.count): void {
  const center = toVec3(o.at, _center);
  const colors = Array.isArray(o.color) ? (o.color as THREE.ColorRepresentation[]) : [o.color as THREE.ColorRepresentation];
  for (let k = 0; k < colors.length; k++) (_palette[k] ??= new THREE.Color()).set(colors[k]!);
  const dir = o.velocity?.dir ? toVec3(o.velocity.dir, _dir).normalize() : UP;
  _q.setFromUnitVectors(UP, dir);
  const cone = Math.cos(Math.min(Math.PI, o.velocity?.cone ?? 0.35));
  const axisName = o.ring?.axis ?? 'y';
  _axis.set(axisName === 'x' ? 1 : 0, axisName === 'y' ? 1 : 0, axisName === 'z' ? 1 : 0);
  const p: ParticleRecord = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, g: 0, b: 0,
    life: 0, size: 0, spin: 0, intensity: 0, delay: 0,
    endScale: o.endScale ?? 0.25, gravity: o.gravity ?? 0, drag: o.drag ?? 0,
    shape: o.shape ?? 'dot', stretch: o.stretch ?? 0, hot: o.hot ?? 0,
  };
  for (let i = 0; i < count; i++) {
    _v.copy(center);
    if (o.ring) {
      const a = Math.random() * Math.PI * 2;
      const r = rnd(o.ring.radius);
      if (axisName === 'y') _t1.set(Math.cos(a), 0, Math.sin(a));
      else if (axisName === 'z') _t1.set(Math.cos(a), Math.sin(a), 0);
      else _t1.set(0, Math.cos(a), Math.sin(a));
      _v.addScaledVector(_t1, r);
    }
    if (o.spread !== undefined) {
      if (typeof o.spread === 'number') {
        coneDir(-1, _t2);
        _v.addScaledVector(_t2, Math.cbrt(Math.random()) * o.spread);
      } else {
        _v.x += (Math.random() * 2 - 1) * o.spread[0];
        _v.y += (Math.random() * 2 - 1) * o.spread[1];
        _v.z += (Math.random() * 2 - 1) * o.spread[2];
      }
    }
    // velocity
    _d.set(0, 0, 0);
    const speed = rnd(o.velocity?.speed, 0);
    if (speed !== 0) _d.add(coneDir(cone, _t2).applyQuaternion(_q).multiplyScalar(speed));
    const radial = rnd(o.velocity?.radial, 0);
    if (radial !== 0) {
      _t2.subVectors(_v, center);
      if (_t2.lengthSq() < 1e-8) coneDir(-1, _t2);
      _d.addScaledVector(_t2.normalize(), radial);
    }
    const swirl = rnd(o.velocity?.swirl, 0);
    if (swirl !== 0) {
      _t2.subVectors(_v, center);
      _t1.crossVectors(_axis, _t2);
      if (_t1.lengthSq() > 1e-8) _d.addScaledVector(_t1.normalize(), swirl);
    }
    const c = _palette[(Math.random() * colors.length) | 0]!;
    p.x = _v.x;
    p.y = _v.y;
    p.z = _v.z;
    p.vx = _d.x;
    p.vy = _d.y;
    p.vz = _d.z;
    p.r = c.r;
    p.g = c.g;
    p.b = c.b;
    p.life = Math.max(0.02, rnd(o.life));
    p.size = rnd(o.size);
    p.spin = rnd(o.spin, 0);
    p.intensity = rnd(o.intensity, (o.blend ?? 'add') === 'add' ? 2 : 1);
    p.delay = rnd(o.delay, 0);
    pool.emit(p);
  }
}
