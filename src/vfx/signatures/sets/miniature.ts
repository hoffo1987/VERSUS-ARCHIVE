import * as THREE from 'three/webgpu';
import { type Sig, type Draw, canvasTex, glowMat, popIn, shapeGeo, solidMat, spriteMat } from '../kit';
import type { Surface } from '../../entrances/foley';
import { foleySound } from '../../entrances/recordings';

// Pan from the moving prop, including the shorter arcs in reduced motion.
// The same callback owns the flash and the sound, even during hit-stop.
export function propSound(s: Sig, kind: Surface) {
  const p = new THREE.Vector3();
  return (source: THREE.Vector3, semitones: number, volume: number, duration?: number) => {
    const pan = THREE.MathUtils.clamp(p.copy(source).project(s.fx.camera).x * 0.81, -0.65, 0.65);
    const rate = 2 ** (semitones / 12);
    s.fx.sfx(foleySound(kind, rate), { pan, volume, rate, duration });
  };
}

export type XYZ = [x: number, y: number, z: number];

/** A small, lit model with its own pivot. The scope owns the assembly as one tree.
 * Local x/y follow the shot at lift-off. Rotations on the pivot expose the sides. */
export function miniature(s: Sig, at: THREE.Vector3) {
  const carrier = s.fx.add(new THREE.Group());
  carrier.position.copy(at);
  carrier.quaternion.copy(s.fx.camera.quaternion);
  const pivot = new THREE.Group();
  carrier.add(pivot);
  function show(t = 0, end = 0.68, duration = 0.16) {
    popIn(s, pivot, t, duration);
    s.drop(carrier, end, 0.2);
  }
  return { carrier, pivot, show, ...parts(s, pivot) };
}

/** Reuse the same lit materials, texture ownership and bevels for both scales of model.
 * A leading * denotes metal. A leading + denotes a self-lit surface. */
export function parts(s: Pick<Sig, 'fx'>, pivot: THREE.Object3D, units = 1) {
  const paints = new Map<string, THREE.Material>();
  // Wheels, feathers, fasteners and keys recur within one model. Keep the
  // geometry immutable and scope-owned, even if a child detaches mid-action.
  const shapes = new Map<string, THREE.BufferGeometry>();
  function shape(key: string, create: () => THREE.BufferGeometry) {
    const cached = shapes.get(key);
    if (cached) return cached;
    const geometry = s.fx.track(create());
    shapes.set(key, geometry);
    return geometry;
  }
  function paint(color: string) {
    const cached = paints.get(color);
    if (cached) return cached;
    const c = color.replace(/^[+*]/, '');
    const metal = color.startsWith('*');
    const material = color.startsWith('+') ? glowMat(s, c, { intensity: units === 1 ? 2.45 : 1.65 }).material
      : solidMat(s, c, { metal: metal ? 0.83 : 0.14, rough: metal ? 0.28 : 0.51, emissive: c, emissiveIntensity: metal ? 0.32 : 0.58 });
    paints.set(color, material);
    return material;
  }
  function part(geometry: THREE.BufferGeometry, color: string | THREE.Material, p: XYZ, parent: THREE.Object3D = pivot) {
    const mesh = new THREE.Mesh(geometry, typeof color === 'string' ? paint(color) : color);
    mesh.position.set(...p);
    parent.add(mesh);
    return mesh;
  }
  const box = (c: string, p: XYZ, dims: XYZ, parent?: THREE.Object3D) =>
    part(shape('box:' + dims, () => new THREE.BoxGeometry(...dims)), c, p, parent);
  function ball(c: string, p: XYZ, radii: XYZ, parent?: THREE.Object3D) {
    const m = part(shape('ball', () => new THREE.SphereGeometry(1, 16, 10)), c, p, parent);
    m.scale.set(...radii);
    return m;
  }
  function rod(c: string, a: XYZ, b: XYZ, r: number, tip = r, parent?: THREE.Object3D) {
    const dir = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
    const h = dir.length();
    const tube = shape(`rod:${tip},${r},${h}`, () => new THREE.CylinderGeometry(tip, r, h, 12));
    const mesh = part(tube, c,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], parent);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }
  const ring = (c: string, p: XYZ, r: number, tube: number, parent?: THREE.Object3D) =>
    part(shape(`ring:${r},${tube}`, () => new THREE.TorusGeometry(r, tube, 7, 40)), c, p, parent);
  const cut = (c: string, p: XYZ, pts: [number, number][], depth = units * 0.04, parent?: THREE.Object3D) =>
    part(shapeGeo(pts, depth, 0.004 * units), c, p, parent);
  function print(draw: Draw, p: XYZ, w: number, h: number, parent?: THREE.Object3D) {
    const ink = spriteMat(s, canvasTex(s, draw, 256, h / w), { blend: 'alpha' });
    const m = part(new THREE.PlaneGeometry(w, h), ink, p, parent);
    m.renderOrder = 30;
    return m;
  }
  return { part, box, ball, rod, ring, cut, print };
}

/** A tube that follows moving attachment points. Fill the samples in local
 * coordinates, then bend it once per tick. The mesh and vectors are reused. */
export function strand(s: Pick<Sig, 'fx'>, parent: THREE.Object3D, material: THREE.Material, segments: number, closed = false) {
  const sides = 7;
  const geometry = s.fx.track(new THREE.PlaneGeometry(1, 1, segments, sides));
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const pts = Array.from({ length: segments + 1 }, () => new THREE.Vector3());
  const axis = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const rim = Array.from({ length: sides + 1 }, (_, j) => {
    const a = 2 * Math.PI * j / sides;
    return { c: Math.cos(a), s: Math.sin(a) };
  });
  function bend(radius: number) {
    if (closed) pts[segments]!.copy(pts[0]!);
    for (let i = 0; i < (closed ? segments : segments + 1); i++) {
      const prev = i ? i - 1 : closed ? segments - 1 : 0;
      const next = i < segments ? i + 1 : closed ? 1 : segments;
      axis.subVectors(pts[next]!, pts[prev]!).normalize();
      if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
      const p = pts[i]!;
      if (!i || Math.abs(axis.dot(u)) > 0.999) {
        if (Math.abs(axis.y) < 0.9) u.set(0, 1, 0);
        else u.set(0, 0, 1);
      }
      v.crossVectors(axis, u).normalize();
      u.crossVectors(v, axis).normalize();
      for (let j = 0; j <= sides; j++) {
        const k = i + (segments + 1) * j;
        n.copy(u).multiplyScalar(rim[j]!.c).addScaledVector(v, rim[j]!.s);
        position.setXYZ(k, p.x + n.x * radius, p.y + n.y * radius, p.z + n.z * radius);
        normal.setXYZ(k, n.x, n.y, n.z);
      }
    }
    if (closed) {
      for (let j = 0; j <= sides; j++) {
        const k = (segments + 1) * j;
        position.copyAt(k + segments, position, k);
        normal.copyAt(k + segments, normal, k);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  return { mesh, pts, bend };
}
