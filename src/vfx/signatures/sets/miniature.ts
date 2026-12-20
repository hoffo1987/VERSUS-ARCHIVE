import * as THREE from 'three/webgpu';
import { type Sig, type Draw, canvasTex, glowMat, popIn, shapeGeo, solidMat, spriteMat } from '../kit';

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
export function parts(s: Pick<Sig, 'fx'>, pivot: THREE.Group, units = 1) {
  const paints = new Map<string, THREE.Material>();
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
  const box = (c: string, p: XYZ, dims: XYZ, parent?: THREE.Object3D) => part(new THREE.BoxGeometry(...dims), c, p, parent);
  function ball(c: string, p: XYZ, radii: XYZ, parent?: THREE.Object3D) {
    const m = part(new THREE.SphereGeometry(1, 16, 10), c, p, parent);
    m.scale.set(...radii);
    return m;
  }
  function rod(c: string, a: XYZ, b: XYZ, r: number, tip = r, parent?: THREE.Object3D) {
    const dir = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
    const mesh = part(new THREE.CylinderGeometry(tip, r, dir.length(), 12), c,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], parent);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }
  const ring = (c: string, p: XYZ, r: number, tube: number, parent?: THREE.Object3D) =>
    part(new THREE.TorusGeometry(r, tube, 7, 40), c, p, parent);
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
