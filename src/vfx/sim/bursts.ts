import * as THREE from 'three/webgpu';
import { If, Loop, cross, cos, float, hash, int, length, max, mix, normalize, select, sin, storage, uint, uniform, vec3 } from 'three/tsl';
import { toVec3, type BurstOptions, type Range } from '../particles';

/**
 * Births on the GPU. A burst crosses to it as fifteen rows of numbers, whatever the count: where, how fast, for how
 * long, between which extremes. The compute shader that gives birth to its particles draws the dice itself, so
 * four thousand fragments cost the CPU what one did.
 */

/** Bursts a pool takes in one frame; the ones beyond wait for the next. */
const BURSTS = 128;
/** log2(BURSTS): steps of the search for the burst a newborn belongs to. */
const SEARCH = 7;
/** Rows (vec4) of a burst, the last five its colours. */
const ROWS = 15;
const PALETTE = 5;

export type Float = THREE.Node<'float'>;
export type UInt = THREE.Node<'uint'>;
export type V3 = THREE.Node<'vec3'>;
export type V4 = THREE.Node<'vec4'>;

/**
 * The slots of a pool. Particles are written one after the other around a ring, so the living are always the
 * stretch between `first` and the last one written: what is simulated and drawn is that stretch, nothing when
 * the table is quiet. A ring that is full takes back its oldest slots.
 */
export class Ring {
  readonly capacity: number;
  private head = 0;
  private tail = 0;
  private readonly batches: { end: number; until: number }[] = [];

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  /** Takes `count` slots, in use until the time `until`; returns the first (not wrapped). */
  take(count: number, until: number): number {
    const start = this.head;
    this.head += count;
    this.tail = Math.max(this.tail, this.head - this.capacity);
    this.batches.push({ end: this.head, until });
    return start;
  }

  /** Frees the oldest slots whose particles are all dead at `now`. */
  retire(now: number): void {
    const b = this.batches;
    while (b.length && (b[0]!.until < now || b[0]!.end <= this.tail)) this.tail = Math.max(this.tail, b.shift()!.end);
  }

  clear(): void {
    this.tail = this.head;
    this.batches.length = 0;
  }

  get live(): number {
    return this.head - this.tail;
  }

  get first(): number {
    return this.tail % this.capacity;
  }
}

const span = (r: Range | undefined, fallback = 0): readonly [number, number] =>
  r === undefined ? [fallback, fallback] : typeof r === 'number' ? [r, r] : r;

const _v = new THREE.Vector3();
const _c = new THREE.Color();
const AXES = { x: 0, y: 1, z: 2 } as const;

/** What a pool adds to a burst: numbers of its own, carried to the newborn as they are. */
export interface BurstExtra {
  count: number;
  /** Shape of a sprite, matter of a solid. */
  type: number;
  flag: number;
  /** Seconds added to the life of each. */
  linger?: number;
}

/** The bursts of a frame, on their way to the GPU. */
export class Births {
  /** Slot of the frame's first newborn, and how many bursts there are. */
  readonly start = uniform(0, 'uint');
  private readonly bursts = uniform(0, 'int');
  private readonly rows = new Float32Array(BURSTS * ROWS * 4);
  private readonly attribute = new THREE.StorageBufferAttribute(this.rows, 4);
  private readonly buffer = storage(this.attribute, 'vec4', BURSTS * ROWS).toReadOnly();
  private readonly waiting: [BurstOptions, BurstExtra][] = [];
  private written = 0;
  private total = 0;
  private longest = 0;

  push(o: BurstOptions, extra: BurstExtra): void {
    if (this.written === BURSTS) {
      this.waiting.push([o, extra]);
      return;
    }
    const rows = this.rows;
    let i = this.written++ * ROWS * 4;
    const row = (x: number, y: number, z: number, w: number): void => {
      rows[i++] = x;
      rows[i++] = y;
      rows[i++] = z;
      rows[i++] = w;
    };
    const v = o.velocity;
    const at = toVec3(o.at, _v);
    row(at.x, at.y, at.z, this.total);
    if (typeof o.spread === 'number') row(o.spread, 0, 0, 1);
    else row(o.spread?.[0] ?? 0, o.spread?.[1] ?? 0, o.spread?.[2] ?? 0, 0);
    const radius = span(o.ring?.radius);
    row(radius[0], radius[1], AXES[o.ring?.axis ?? 'y'], Math.floor(Math.random() * 0x1000000));
    if (v?.dir) toVec3(v.dir, _v).normalize();
    else _v.set(0, 1, 0);
    row(_v.x, _v.y, _v.z, Math.cos(Math.min(Math.PI, v?.cone ?? 0.35)));
    row(...span(v?.speed), ...span(v?.radial));
    const life = span(o.life);
    row(...span(v?.swirl), ...life);
    row(...span(o.size), ...span(o.intensity, (o.blend ?? 'add') === 'add' ? 2 : 1));
    const delay = span(o.delay);
    row(...span(o.spin), ...delay);
    row(o.gravity ?? 0, o.drag ?? 0, extra.type, o.endScale ?? 0.25);
    const colors = (Array.isArray(o.color) ? o.color : [o.color]) as THREE.ColorRepresentation[];
    const n = Math.min(PALETTE, colors.length);
    row(o.stretch ?? 0, o.hot ?? 0, n, extra.flag);
    for (let k = 0; k < n; k++) {
      _c.set(colors[k]!);
      row(_c.r, _c.g, _c.b, extra.linger ?? 0);
    }
    this.total += extra.count;
    this.longest = Math.max(this.longest, Math.max(0.02, ...life) + Math.max(0, ...delay) + (extra.linger ?? 0));
  }

  /** Sends the frame's bursts; returns how many are born, after giving them their slots in `ring`. */
  send(ring: Ring, now: number): number {
    if (this.written === 0) return 0;
    const born = Math.min(this.total, ring.capacity);
    if (born) {
      this.attribute.clearUpdateRanges();
      this.attribute.addUpdateRange(0, this.written * ROWS * 4);
      this.attribute.needsUpdate = true;
      this.bursts.value = this.written;
      // a little slack: the clock of the GPU adds up the same steps in single precision
      this.start.value = ring.take(born, now + this.longest + 0.05) % ring.capacity;
    }
    this.written = this.total = this.longest = 0;
    if (this.waiting.length) {
      for (const [o, extra] of this.waiting.splice(0)) this.push(o, extra);
    }
    return born;
  }

  clear(): void {
    this.written = this.total = this.longest = 0;
    this.waiting.length = 0;
  }

  /** Inside a compute shader: everything about the `i`-th particle born this frame. */
  newborn(i: UInt) {
    const at = (burst: THREE.Node<'int'>, row: number) => this.buffer.element(burst.mul(ROWS).add(row)) as unknown as V4;
    const burst = int(0).toVar();
    const hi = this.bursts.sub(1).toVar();
    Loop(SEARCH, () => {
      const mid = burst.add(hi).add(1).div(2).toVar();
      If(float(i).greaterThanEqual(at(mid, 0).w), () => {
        burst.assign(mid);
      }).Else(() => {
        hi.assign(mid.sub(1));
      });
    });
    const [centre, spread, ring, aim, push, turn, body, spin, fall, look] = Array.from({ length: ROWS - PALETTE }, (_, r) => at(burst, r).toVar()) as V4[] as [V4, V4, V4, V4, V4, V4, V4, V4, V4, V4];

    const seed = uint(ring.w).add(i.mul(uint(32))).toVar();
    /** 0..1, one die per `k` (0..31) */
    const dice = (k: number) => hash(seed.add(uint(k))) as Float;
    const between = (r: THREE.Node<'vec2'>, k: number) => mix(r.x, r.y, dice(k));
    /** a direction within a cone around `dir` (`cosMax` −1: any direction) */
    const inCone = (dir: V3, cosMax: Float, k: number): V3 => {
      const z = mix(cosMax, float(1), dice(k)).toVar();
      const phi = dice(k + 1).mul(Math.PI * 2).toVar();
      const s = max(float(1).sub(z.mul(z)), 0).sqrt();
      const a = normalize(cross(select(dir.y.abs().lessThan(0.99), vec3(0, 1, 0), vec3(1, 0, 0)), dir)).toVar();
      return dir.mul(z).add(a.mul(cos(phi).mul(s))).add(cross(dir, a).mul(sin(phi).mul(s))) as V3;
    };
    const anywhere = (k: number) => inCone(vec3(0, 1, 0), float(-1), k);

    // where: on a circle, then scattered in a ball or a box
    const a = dice(0).mul(Math.PI * 2);
    const c = cos(a).toVar();
    const s = sin(a).toVar();
    const isX = ring.z.lessThan(0.5);
    const isY = ring.z.lessThan(1.5);
    const circle = select(isX, vec3(0, c, s), select(isY, vec3(c, 0, s), vec3(c, s, 0)));
    const ball = anywhere(2).mul(dice(4).pow(1 / 3)).mul(spread.x);
    const box = vec3(dice(2), dice(3), dice(4)).mul(2).sub(1).mul(spread.xyz);
    const out = circle.mul(between(ring.xy, 1)).add(select(spread.w.greaterThan(0.5), ball, box)).toVar();
    // how fast: along the cone, away from the centre, around the axis
    const far = length(out).toVar();
    const away = select(far.greaterThan(1e-4), out.div(max(far, 1e-4)), anywhere(5));
    const around = cross(select(isX, vec3(1, 0, 0), select(isY, vec3(0, 1, 0), vec3(0, 0, 1))), out).toVar();
    const velocity = inCone(aim.xyz, aim.w, 7)
      .mul(between(push.xy, 9))
      .add(away.mul(between(push.zw, 10)))
      .add(around.div(max(length(around), 1e-4)).mul(between(turn.xy, 11)));
    const colour = this.buffer.element(burst.mul(ROWS).add(ROWS - PALETTE).add(int(dice(12).mul(look.z).min(look.z.sub(1))))) as unknown as V4;
    return {
      dice,
      anywhere,
      position: centre.xyz.add(out) as V3,
      velocity: velocity as V3,
      life: max(0.02, between(turn.zw, 13)) as Float,
      /** Seconds a solid stays on the table beyond its life. */
      linger: colour.w,
      sizes: body.xy,
      size: between(body.xy, 14) as Float,
      intensity: between(body.zw, 15) as Float,
      spin: between(spin.xy, 16) as Float,
      delay: between(spin.zw, 17) as Float,
      gravity: fall.x,
      drag: fall.y,
      type: fall.z,
      endScale: fall.w,
      stretch: look.x,
      hot: look.y,
      flag: look.w,
      color: colour.xyz as V3,
    };
  }
}

/** Slot of the `i`-th of a stretch of the ring that starts at `first`. */
export const slotOf = (first: UInt, i: UInt, capacity: number): UInt => first.add(i).mod(uint(capacity)) as UInt;
