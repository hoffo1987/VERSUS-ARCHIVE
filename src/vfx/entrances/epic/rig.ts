import * as THREE from 'three/webgpu';
import type { EntranceContext } from '../../types';
import { parts, type XYZ } from '../../signatures/sets/miniature';
import type { Draw } from '../../signatures/kit';
import { drape } from './cloth';
import type { Take, View } from '../score';

type Cue = Take['effects'][number];
type Build = (tools: ReturnType<typeof rig>) => void;
export interface Opening {
  lead: number;
  open: View;
  build: Build;
  cues: Cue[];
}
export type Openings = Readonly<Record<string, Opening>>;

/** Everything in the opening uses the same clock, angles and stage coordinates as
 * the card. Opening cues may continue over the reveal, e.g. a weapon in flight.
 * The original score starts on 'reveal' and its own prop on 'sig'. */
export function act(lead: number, open: View, build: Build, ...cues: Cue[]): Opening {
  return { lead, open, build, cues };
}

export function sequence(take: Take, { lead, open, cues }: Opening): Take {
  const delay = <T extends { at: number }>(e: T): T => ({ ...e, at: e.at + lead });
  return {
    beat: take.beat + lead, from: take.from,
    keys: take.keys.map(delay),
    views: [open, ...take.views.map(delay)],
    effects: [...cues, ...take.effects.map(e => e.kind === 'setting' ? e : delay(e))],
  };
}

const DEG = Math.PI / 180;
const origin: XYZ = [0, 0, 0];
const angles = ([x, y, z]: XYZ) => ({ x: x * DEG, y: y * DEG, z: z * DEG });

/** The prop assembly is prepared with the scene so its materials warm before
 * the camera arrives. A single clock owns every hinge, light and release, even
 * when paused part way through a swing. No camera pose is sampled at preload. */
export function rig(ctx: EntranceContext, tl: gsap.core.Timeline) {
  const stage = ctx.fx.add(new THREE.Group());
  stage.position.copy(ctx.rest.position);
  stage.scale.setScalar(0.01);
  const calm = ctx.sm.rig.calm;
  const rotations = new WeakMap<THREE.Object3D, ReturnType<typeof angles>>();
  const floor = 100 * (ctx.pedestalTop.y - ctx.rest.position.y);
  const place = (obj: THREE.Object3D, p: XYZ, r: XYZ = origin) => {
    obj.position.set(...p);
    obj.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG);
    return obj;
  };
  function group(parent: THREE.Object3D, p: XYZ = origin, r: XYZ = origin) {
    const node = new THREE.Group();
    place(node, p, r);
    parent.add(node);
    return node;
  }
  function move(obj: THREE.Object3D, at: number, span: number, [x, y, z]: XYZ, ease = 'sine.inOut') {
    tl.to(obj.position, { x, y, z, ease, duration: span / 100 }, at / 100);
  }
  function turn(obj: THREE.Object3D, at: number, span: number, r: XYZ, ease = 'sine.inOut') {
    const target = angles(r);
    if (calm) {
      const start = rotations.get(obj) ?? obj.rotation;
      for (const axis of ['x', 'y', 'z'] as const) {
        target[axis] = start[axis] + THREE.MathUtils.euclideanModulo(target[axis] - start[axis] + Math.PI, 2 * Math.PI) - Math.PI;
      }
      rotations.set(obj, target);
    }
    tl.to(obj.rotation, { ...target, ease, duration: span / 100 }, at / 100);
  }
  function size(obj: THREE.Object3D, at: number, span: number, dims: number | XYZ, ease = 'power2.out') {
    const [x, y, z] = typeof dims === 'number' ? [dims, dims, dims] : dims;
    tl.to(obj.scale, { x, y, z, ease, duration: span / 100 }, at / 100);
  }
  /** One rigid object or articulated family. The mount only handles arrival and
   * departure, so a blade may fold independently as the entire set recedes. */
  function model(at: number, end: number, p: XYZ = origin, r: XYZ = origin, enter = 18, leave = 19) {
    const mount = group(stage, p, r);
    const root = group(mount);
    const m = parts(ctx, root, 100);
    mount.visible = false;
    const initial = calm ? 0.88 : 0.001;
    mount.scale.setScalar(enter ? initial : 1);
    tl.set(mount, { visible: true }, at / 100);
    if (enter) size(mount, at, enter, 1, 'power2.out');
    if (leave) size(mount, end - leave, leave, initial, 'power2.in');
    tl.set(mount, { visible: false }, end / 100);
    function tube(color: string, radius: number, path: XYZ[], parent = root, closed = false) {
      const arc = new THREE.CatmullRomCurve3(path.map(q => new THREE.Vector3(...q)), closed);
      return m.part(new THREE.TubeGeometry(arc, Math.max(20, path.length * 5), radius, 7, closed), color, origin, parent);
    }
    function gem(color: string, pos: XYZ, radii: XYZ, parent = root) {
      const mesh = m.part(new THREE.OctahedronGeometry(1), color, pos, parent);
      mesh.scale.set(...radii);
      return mesh;
    }
    /** A taut line between articulated points. On release the loose end
     * reels back into the first anchor, even when both parents are moving. */
    function cable(color: string, radius: number, from: THREE.Object3D, to: THREE.Object3D, release: number, rewind = 12) {
      const line = m.rod(color, [0, -0.5, 0], [0, 0.5, 0], radius);
      const a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const tension = { length: 1 };
      const sync = () => {
        if (!mount.visible || tension.length <= 0) return;
        root.worldToLocal(from.getWorldPosition(a));
        root.worldToLocal(to.getWorldPosition(b));
        b.sub(a);
        line.position.copy(a).addScaledVector(b, 0.5 * tension.length);
        line.scale.y = Math.max(0.001, b.length() * tension.length);
        line.quaternion.setFromUnitVectors(up, b.normalize());
      };
      const stop = ctx.fx.onUpdate(sync);
      tl.call(sync, [], at / 100);
      tl.to(tension, { length: 0, duration: rewind / 100, ease: 'power1.in',
        onComplete: () => { line.visible = false; stop(); } }, release / 100);
    }
    function cloth(draw: Draw, p: XYZ, width: number, height: number, wind: number, neck = 1, parent = root) {
      const mesh = drape(ctx, tl, at, end, width, height, draw, wind, neck);
      mesh.position.set(...p);
      parent.add(mesh);
      return mesh;
    }
    return { ...m, root, mount, tube, gem, cable, cloth };
  }
  function spark(obj: THREE.Object3D, at: number, local: XYZ, color: string, strength = 1) {
    tl.call(() => {
      const p = obj.localToWorld(new THREE.Vector3(...local));
      ctx.fx.burst({ at: p, count: 1, color, shape: 'star', size: 0.47 * strength,
        life: 0.29, intensity: calm ? 1.4 : 3.2, spin: 1.3, endScale: 0.1 });
      ctx.fx.light(p, { color, duration: 0.29, intensity: (calm ? 0.95 : 3.6) * strength, distance: 2.4 });
    }, [], at / 100);
  }
  function trail(obj: THREE.Object3D, start: number, end: number, color: string, width: number) {
    if (calm) return;
    let stop: ((fade?: number) => void) | undefined;
    tl.call(() => { stop = ctx.fx.trail(obj, { color, width: width / 100, length: 11, intensity: 1.6 }); }, [], start / 100);
    tl.call(() => stop?.(0.17), [], end / 100);
  }
  return { floor, group, move, turn, size, model, spark, trail };
}
