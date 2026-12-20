import * as THREE from 'three/webgpu';
import type { RigidBody, World } from '@dimforge/rapier3d';
import { BOARD, PANEL_TOP, PEDESTAL, SLAB, SLOT_WELL, TABLE, panelBounds, slotCenter, type PlayerId } from './layout';

/**
 * The weight of the slabs (Rapier). A slab that nothing disturbs is not simulated: it rests exactly on its slot. One
 * that takes a blow becomes a rigid body until it has settled: it lands on a corner, slaps flat, knocks against the
 * lip of its well, and the magnets of the slot bring it back to the exact pose it had. In a duel the same magnets
 * hold a slab up in the air, or let go of it: then it is thrown against the backboard.
 *
 * The engine (3 MB of WASM, its own file) loads in the background and nothing waits for it; until then, or with
 * `?physics=0`, `hop` and `toss` answer false and the callers play the plain animation they had.
 */

/** One unit is 10 cm: a falling slab gains 98 units a second, every second. */
const GRAVITY = 98;
const STEP = 1 / 240;
/** Longest stretch simulated in one frame (a match played at ×8 asks for 0.4 s at a time). */
const MAX_STEPS = 100;
/** A change of speed that is neither gravity nor magnets, in one step: the slab ran into something. */
const KNOCK = 2.5;
const FLAT = -Math.PI / 2;
/** The magnets of a slot: how fast they centre the slab while it rattles, and how fast they put it down. */
const CENTRING = 14;
const SEATING = 60;

interface Pose {
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
}

/** A magnet: how fast it pulls (rad/s of the spring), how much of the swing it takes out (1 = none is left). */
export interface Magnet {
  rate: number;
  damping: number;
}

export interface HopOptions {
  height: number;
  /** Lean it has reached when it comes down (rad). */
  tilt?: number;
  /** Seconds from the blow to rest. */
  duration?: number;
  /** Where the blow comes from: the edge on that side lifts first. Omit for the middle of the table. */
  from?: THREE.Vector3;
}

export interface TossOptions {
  velocity: THREE.Vector3;
  /** Turning speed around the world axes (rad/s). */
  spin: THREE.Vector3;
  /** Where the magnets bring it, and how. Omit to let it fall (they still hold half of its weight: it can be read). */
  home?: { position: THREE.Vector3; rotation: THREE.Euler; pull: Magnet; turn: Magnet };
  /** It hit something: where, and how fast. */
  onHit?: (at: THREE.Vector3, speed: number) => void;
}

interface Held {
  readonly obj: THREE.Object3D;
  readonly body: RigidBody;
  /** The pose the magnets aim at; unused while `free`. */
  readonly home: Pose;
  /** Lies in a slot: it is put down exactly and let go once it has settled. */
  readonly lying: boolean;
  free: boolean;
  pull: Magnet;
  turn: Magnet;
  age: number;
  /** Lying: the slot's magnets close between these two ages. */
  seatAt: number;
  restAt: number;
  /** Stuck to the board until this age, then it falls. */
  dropAt: number;
  /** No second hit is reported before this age. */
  hushed: number;
  /** Speed on the way into the current step. */
  readonly pace: THREE.Vector3;
  onHit: TossOptions['onHit'];
  /** The last two steps, and what was drawn. */
  readonly was: Pose;
  readonly now: Pose;
  readonly shown: Pose;
}

const pose = (): Pose => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() });
const copy = (to: Pose, from: Pose): void => {
  to.p.copy(from.p);
  to.q.copy(from.q);
};
const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(FLAT, 0, 0));
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _e = new THREE.Vector3();
const _u = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _side: Magnet = { rate: 0, damping: 0.8 };
const _down: Magnet = { rate: 0, damping: 1 };

/** Turn that takes `from` to `to`, as an axis times an angle. */
function turnBetween(from: THREE.Quaternion, to: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  _q.copy(from).invert().premultiply(to);
  if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
  const s = Math.hypot(_q.x, _q.y, _q.z);
  return s < 1e-7 ? out.set(0, 0, 0) : out.set(_q.x, _q.y, _q.z).multiplyScalar((2 * Math.atan2(s, _q.w)) / s);
}

/** One step of a damped spring, `offset` away from where it wants to be: stable whatever its rate. */
const spring = (speed: number, offset: number, m: Magnet): number =>
  (speed + offset * m.rate * m.rate * STEP) / (1 + 2 * m.damping * m.rate * STEP + m.rate * m.rate * STEP * STEP);

export class TablePhysics {
  private world: World | null = null;
  private rapier: typeof import('@dimforge/rapier3d') | null = null;
  private readonly held = new Map<THREE.Object3D, Held>();
  private left = 0;

  get ready(): boolean {
    return this.world !== null;
  }

  async load(): Promise<void> {
    if (this.world || new URLSearchParams(location.search).get('physics') === '0') return;
    try {
      this.rapier = await import('@dimforge/rapier3d');
      this.warmContacts();
      this.world = this.buildTable();
    } catch (err) {
      console.warn('[physics] not available, the slabs keep their plain animation', err);
    }
  }

  /** Exercise Rapier's lazy WASM collision and CCD paths during boot, away from the first placement. */
  private warmContacts(): void {
    const { World, ColliderDesc, RigidBodyDesc } = this.rapier!;
    const world = new World({ x: 0, y: -GRAVITY, z: 0 });
    try {
      world.timestep = STEP;
      world.createCollider(ColliderDesc.cuboid(2, 0.5, 2).setTranslation(0, -0.5, 0));
      const body = world.createRigidBody(
        RigidBodyDesc.dynamic().setTranslation(0, SLAB.D / 2 + 0.01, 0).setLinvel(0, -5, 0).setCcdEnabled(true),
      );
      world.createCollider(ColliderDesc.cuboid(SLAB.W / 2, SLAB.D / 2, SLAB.H / 2).setMass(1), body);
      for (let i = 0; i < 4; i++) world.step();
    } finally {
      world.free();
    }
  }

  /** Floor of the wells, the decks around them, the shell between the decks, the pedestal, the backboard. */
  private buildTable(): World {
    const { World, ColliderDesc } = this.rapier!;
    const world = new World({ x: 0, y: -GRAVITY, z: 0 });
    world.timestep = STEP;
    const solid = (desc: InstanceType<typeof ColliderDesc>, x: number, y: number, z: number): void => {
      world.createCollider(desc.setTranslation(x, y, z).setFriction(0.55).setRestitution(0.3));
    };
    const block = (x0: number, x1: number, z0: number, z1: number, top: number): void => {
      if (x1 - x0 > 0.01 && z1 - z0 > 0.01)
        solid(ColliderDesc.cuboid((x1 - x0) / 2, 0.5, (z1 - z0) / 2), (x0 + x1) / 2, top - 0.5, (z0 + z1) / 2);
    };
    block(TABLE.minX, TABLE.maxX, BOARD.z - 0.4, TABLE.maxZ, 0);
    for (const player of [0, 1] as PlayerId[]) {
      const b = panelBounds(player);
      const rows = [[0, 1, 2, 3], [4, 5, 6]].map((row) => row.map((i) => slotCenter(player, i)).sort((p, q) => p.x - q.x));
      let z = b.z0;
      for (const row of rows) {
        const z0 = row[0]!.z - SLOT_WELL.H / 2;
        const z1 = row[0]!.z + SLOT_WELL.H / 2;
        block(b.x0, b.x1, z, z0, PANEL_TOP);
        let x = b.x0;
        for (const c of row) {
          block(x, c.x - SLOT_WELL.W / 2, z0, z1, PANEL_TOP);
          x = c.x + SLOT_WELL.W / 2;
        }
        block(x, b.x1, z0, z1, PANEL_TOP);
        z = z1;
      }
      block(b.x0, b.x1, z, b.z1, PANEL_TOP);
    }
    block(panelBounds(0).x1, panelBounds(1).x0, TABLE.minZ, TABLE.chamferZ, 0.03);
    solid(ColliderDesc.cylinder(0.0725, PEDESTAL.baseR), PEDESTAL.x, 0.0725, PEDESTAL.z);
    solid(ColliderDesc.cylinder(PEDESTAL.discTopY / 2, 0.92), PEDESTAL.x, PEDESTAL.discTopY / 2, PEDESTAL.z);
    // the housing and the rail it stands on, in the board's own leaning frame
    const lean = new THREE.Quaternion().setFromAxisAngle(_u.set(1, 0, 0), -BOARD.lean);
    const part = (hx: number, hy: number, hz: number, y: number, z: number): void => {
      const at = _v.set(0, y, z).applyQuaternion(lean);
      const desc = ColliderDesc.cuboid(hx, hy, hz).setRotation(lean).setTranslation(at.x, at.y + BOARD.y, at.z + BOARD.z);
      world.createCollider(desc.setFriction(0.9).setRestitution(0.12));
    };
    part(BOARD.W / 2, BOARD.H / 2, 0.17, BOARD.middle, -0.15);
    part(BOARD.W / 2 - 0.6, 0.08, 0.23, 0.06, -0.16);
    // nothing leaves the table: the board goes on upwards, unseen, and so do the other three sides
    part(BOARD.W / 2, 3, 0.17, BOARD.middle + BOARD.H / 2 + 3, -0.15);
    const tall = 4;
    for (const side of [-1, 1]) solid(ColliderDesc.cuboid(0.2, tall, 5), side * (TABLE.maxX + 0.2), tall, 0);
    solid(ColliderDesc.cuboid(TABLE.maxX, tall, 0.2), 0, tall, TABLE.maxZ + 0.2);
    return world;
  }

  /** The slot a slab lies in, if it does. */
  private seatOf(obj: THREE.Object3D): THREE.Vector3 | null {
    if (Math.abs(obj.position.y - SLAB.D / 2) > 0.004 || obj.quaternion.angleTo(FLAT_Q) > 0.01) return null;
    for (const player of [0, 1] as PlayerId[])
      for (let i = 0; i < 7; i++) if (slotCenter(player, i, _c).distanceToSquared(obj.position) < 1e-4) return _c;
    return null;
  }

  /** This object is a slab lying in its slot (or still rattling in it), and there is an engine to throw it. */
  lies(obj: THREE.Object3D): boolean {
    return this.ready && (this.held.get(obj)?.lying === true || this.seatOf(obj) !== null);
  }

  private hold(obj: THREE.Object3D, lying: boolean): Held {
    const { RigidBodyDesc, ColliderDesc } = this.rapier!;
    this.release(obj);
    const { position: p, quaternion: q } = obj;
    const body = this.world!.createRigidBody(
      RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setCcdEnabled(true).setCanSleep(false),
    );
    this.world!.createCollider(ColliderDesc.cuboid(SLAB.W / 2, SLAB.H / 2, SLAB.D / 2).setMass(1).setFriction(0.45).setRestitution(0.35), body);
    const none = { rate: 0, damping: 0 };
    const h: Held = {
      obj, body, lying, home: pose(), free: false, pull: none, turn: none, age: 0, seatAt: 0, restAt: 0, dropAt: Infinity, hushed: 0, onHit: undefined,
      pace: new THREE.Vector3(),
      was: pose(), now: pose(), shown: pose(),
    };
    for (const at of [h.was, h.now, h.shown]) {
      at.p.copy(p);
      at.q.copy(q);
    }
    this.held.set(obj, h);
    return h;
  }

  /** The lying slab as a body, put down again after `duration`. Null if it does not lie in a slot. */
  private wake(obj: THREE.Object3D, duration: number): Held | null {
    if (!this.world) return null;
    let h = this.held.get(obj);
    if (!h?.lying) {
      const seat = this.seatOf(obj);
      if (!seat) return null;
      h = this.hold(obj, true);
      h.home.p.copy(seat);
      h.home.q.copy(FLAT_Q);
    }
    h.restAt = Math.max(h.restAt, h.age + duration);
    h.seatAt = Math.max(h.seatAt, h.age + duration * 0.6);
    return h;
  }

  /**
   * A slab lying in its slot is thrown up by a blow, comes down on an edge, rattles and settles. Returns a function
   * that puts it back at once, or null when there is nothing to throw (no engine, or the slab is not in a slot).
   */
  hop(obj: THREE.Object3D, o: HopOptions): (() => void) | null {
    const duration = o.duration ?? 0.5;
    const h = this.wake(obj, duration);
    if (!h) return null;
    // the jump takes under half of the time it has: low ones fall slower than they would, or nobody would see them
    const air = duration * 0.4;
    const gravity = THREE.MathUtils.clamp((8 * o.height) / (air * air), 30, GRAVITY);
    h.body.setGravityScale(gravity / GRAVITY, true);
    const up = Math.sqrt(2 * gravity * o.height);
    const away = _u.set(obj.position.x - (o.from?.x ?? PEDESTAL.x), 0, obj.position.z - (o.from?.z ?? PEDESTAL.z)).normalize();
    const lean = ((o.tilt ?? 0.06) * rnd(0.6, 1.1) * gravity) / (2 * up);
    const aside = lean * rnd(-0.5, 0.5);
    const v = h.body.linvel(_v);
    const w = h.body.angvel(_w);
    h.body.setLinvel({ x: v.x + away.x * up * 0.12, y: Math.max(v.y, up), z: v.z + away.z * up * 0.12 }, true);
    h.body.setAngvel({ x: w.x + away.z * lean + away.x * aside, y: w.y + lean * rnd(-0.25, 0.25), z: w.z - away.x * lean + away.z * aside }, true);
    return () => {
      if (this.held.get(obj) === h) this.seat(obj);
    };
  }

  /** A slab lying in its slot stays there but can be hit: whatever falls on it makes it jump. */
  brace(obj: THREE.Object3D, duration: number): void {
    this.wake(obj, duration);
  }

  /** A slab in the air, thrown. False when the engine is not there. */
  toss(obj: THREE.Object3D, o: TossOptions): boolean {
    if (!this.world) return false;
    const h = this.hold(obj, false);
    h.body.setLinvel(o.velocity, true);
    h.body.setAngvel(o.spin, true);
    h.onHit = o.onHit;
    if (o.home) {
      h.home.p.copy(o.home.position);
      h.home.q.setFromEuler(o.home.rotation);
      h.pull = o.home.pull;
      h.turn = o.home.turn;
      h.body.setGravityScale(0, true);
    } else {
      h.body.setAngularDamping(0.8);
      this.drop(h);
    }
    return true;
  }

  private drop(h: Held): void {
    h.free = true;
    h.dropAt = Infinity;
    h.body.setGravityScale(0.5, true);
  }

  /** A slab that has just been thrown against the backboard stays flattened on it for a moment before it falls. */
  cling(obj: THREE.Object3D, seconds: number): void {
    const h = this.held.get(obj);
    if (!h) return;
    const out = new THREE.Vector3(0, Math.sin(BOARD.lean), Math.cos(BOARD.lean));
    const off = _v.copy(h.now.p).sub(_w.set(0, BOARD.y, BOARD.z)).dot(out);
    h.home.p.copy(h.now.p).addScaledVector(out, SLAB.D / 2 + 0.02 - off);
    // face or back to the board, whichever is nearer: it keeps the way it has wheeled
    const face = _e.set(0, 0, 1).applyQuaternion(h.now.q);
    if (face.dot(out) < 0) out.negate();
    h.home.q.setFromUnitVectors(face, out).multiply(h.now.q);
    h.free = false;
    h.pull = h.turn = { rate: 70, damping: 1 };
    h.dropAt = h.age + seconds;
    h.body.setGravityScale(0, true);
  }

  /** Let go of a slab where it is: something else moves it from now on. */
  release(obj: THREE.Object3D): void {
    const h = this.held.get(obj);
    if (!h) return;
    this.held.delete(obj);
    this.world!.removeRigidBody(h.body);
  }

  /** Put a slab that was rattling in its slot down at once, exactly; any other is let go where it is. */
  seat(obj: THREE.Object3D): void {
    const h = this.held.get(obj);
    if (!h) return;
    this.release(obj);
    if (!h.lying) return;
    obj.position.copy(h.home.p);
    obj.rotation.set(FLAT, 0, 0);
  }

  clear(): void {
    for (const obj of [...this.held.keys()]) this.seat(obj);
  }

  /** Magnets: the speed each slab takes before the contacts have their say. */
  private magnets(h: Held): void {
    if (h.free) return;
    const { body, home, now } = h;
    body.linvel(_v);
    body.angvel(_w);
    _e.copy(home.p).sub(now.p);
    turnBetween(now.q, home.q, _u);
    if (h.lying) {
      const closing = THREE.MathUtils.smoothstep(h.age, h.seatAt, h.restAt);
      _side.rate = CENTRING + (SEATING - CENTRING) * closing;
      _down.rate = SEATING * closing;
      _v.set(spring(_v.x, _e.x, _side), spring(_v.y, _e.y, _down), spring(_v.z, _e.z, _side));
      _w.set(spring(_w.x, _u.x, _down), spring(_w.y, _u.y, _side), spring(_w.z, _u.z, _down));
    } else {
      _v.set(spring(_v.x, _e.x, h.pull), spring(_v.y, _e.y, h.pull), spring(_v.z, _e.z, h.pull));
      _w.set(spring(_w.x, _u.x, h.turn), spring(_w.y, _u.y, h.turn), spring(_w.z, _u.z, h.turn));
    }
    body.setLinvel(_v, true);
    body.setAngvel(_w, true);
  }

  /** Where a slab touched: the corners that came first, the way it was going (one, an edge, or a whole face). */
  private front(h: Held): THREE.Vector3 {
    const way = _u.copy(h.pace).normalize();
    const corners = Array.from({ length: 8 }, (_, i) =>
      new THREE.Vector3(i & 1 ? SLAB.W / 2 : -SLAB.W / 2, i & 2 ? SLAB.H / 2 : -SLAB.H / 2, i & 4 ? SLAB.D / 2 : -SLAB.D / 2).applyQuaternion(h.now.q),
    );
    const first = Math.max(...corners.map((c) => c.dot(way)));
    const touching = corners.filter((c) => c.dot(way) > first - 0.1);
    return touching.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(touching.length).add(h.now.p);
  }

  /** Once per frame, `dt` in the time of the choreography (hit-stop and slow motion included). */
  step(dt: number): void {
    const world = this.world;
    if (!world || !this.held.size) return;
    // a slab that is no longer where it was drawn is being moved by someone else: it is theirs
    for (const { obj, shown } of [...this.held.values()])
      if (!obj.parent || !obj.position.equals(shown.p) || !obj.quaternion.equals(shown.q)) this.release(obj);
    this.left = Math.min(this.left + dt, MAX_STEPS * STEP);
    const hits: [Held, THREE.Vector3, number][] = [];
    while (this.left >= STEP) {
      this.left -= STEP;
      for (const h of this.held.values()) {
        copy(h.was, h.now);
        this.magnets(h);
        h.body.linvel(h.pace);
      }
      world.step();
      for (const h of this.held.values()) {
        h.age += STEP;
        if (h.age > h.dropAt) this.drop(h);
        h.body.translation(h.now.p);
        h.body.rotation(h.now.q);
        if (!h.onHit) continue;
        const now = h.body.linvel(_v);
        const knock = Math.hypot(now.x - h.pace.x, now.y - h.pace.y + GRAVITY * h.body.gravityScale() * STEP, now.z - h.pace.z);
        if (knock > KNOCK && h.age > h.hushed) {
          h.hushed = h.age + 0.06;
          hits.push([h, this.front(h), knock]);
        }
      }
    }
    const mix = this.left / STEP;
    for (const h of [...this.held.values()]) {
      if (h.lying && h.age >= h.restAt) {
        const settled = h.now.p.distanceTo(h.home.p) < 0.004 && h.now.q.angleTo(h.home.q) < 0.008;
        if (settled || h.age > h.restAt + 0.25) {
          this.seat(h.obj);
          continue;
        }
      }
      h.obj.position.lerpVectors(h.was.p, h.now.p, mix);
      h.obj.quaternion.slerpQuaternions(h.was.q, h.now.q, mix);
      h.shown.p.copy(h.obj.position);
      h.shown.q.copy(h.obj.quaternion);
    }
    for (const [h, at, speed] of hits) h.onHit?.(at, speed);
  }
}

/** There is one table. */
export const physics = new TablePhysics();
