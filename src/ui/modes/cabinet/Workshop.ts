import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { isReducedMotion, preferences } from '../../../engine/preferences';

/** The cabinet is built in front elevation. Z faces the visitor. Each movable assembly has its
 * own pivot. Once assembled we batch every rigid part, including lettering, by finish. */
export type XYZ = [number, number, number];
export type XY = [number, number];
type Parent = T.Object3D;
type Finish = T.Material;
export type Drive = (time: number, engage: number, arrival: number, action: number) => void;
export const pi = Math.PI;
export const tau = pi * 2;
export const sides = [-1, 1] as const;
export const wave = (t: number) => .5 - .5 * Math.cos(t);
export const ease = (u: number) => T.MathUtils.smoothstep(u, 0, 1);

export function group(p: Parent, x = 0, y = 0, z = 0) {
  const part = new T.Group();
  part.position.set(x, y, z);
  p.add(part);
  return part;
}

export function mesh<M extends Finish>(p: Parent, f: M, shape: T.BufferGeometry, x = 0, y = 0, z = 0) {
  const piece = new T.Mesh(shape, f);
  piece.position.set(x, y, z);
  p.add(piece);
  return piece;
}

export function box(p: Parent, f: Finish, w: number, h: number, d: number, x = 0, y = 0, z = 0, round = .022) {
  return mesh(p, f, round > 0 ? new RoundedBoxGeometry(w, h, d, round > .05 ? 3 : 1, round) : new T.BoxGeometry(w, h, d), x, y, z);
}

export function drum(p: Parent, f: Finish, r: number, h: number, x = 0, y = 0, z = 0, top = r, facets = 48) {
  return mesh(p, f, new T.CylinderGeometry(top, r, h, facets), x, y, z);
}

export function disc(p: Parent, f: Finish, r: number, d: number, x = 0, y = 0, z = 0, facets = 48) {
  const a = drum(p, f, r, d, x, y, z, r, facets);
  a.rotation.x = pi / 2;
  return a;
}

export function hoop(p: Parent, f: Finish, r: number, tube: number, x = 0, y = 0, z = 0, arc = tau) {
  const count = r < .16 ? 20 : r < .44 ? 42 : r < 1 ? 64 : 112;
  return mesh(p, f, new T.TorusGeometry(r, tube, 10, Math.max(12, Math.ceil(count * arc / tau)), arc), x, y, z);
}

export function rim(p: Parent, f: Finish, r: number, tube: number, y: number) {
  const a = hoop(p, f, r, tube, 0, y);
  a.rotation.x = pi / 2;
  return a;
}

export function ball(p: Parent, f: Finish, r: number, x = 0, y = 0, z = 0, sy = 1, sz = 1) {
  const n = r < .048 ? 10 : r < .2 ? 18 : 32;
  const piece = mesh(p, f, new T.SphereGeometry(r, n, Math.ceil(n * .65)), x, y, z);
  piece.scale.set(1, sy, sz);
  return piece;
}

/** Lathed profiles are given from the bottom rim upwards. */
export function lathe(p: Parent, f: Finish, profile: XY[], x = 0, y = 0, z = 0, n = 64) {
  return mesh(p, f, new T.LatheGeometry(profile.map(([a, b]) => new T.Vector2(a, b)), n), x, y, z);
}

export function rod(p: Parent, f: Finish, r: number, a: XYZ, b: XYZ, top = r, n = 16) {
  const v = new T.Vector3(...a), dest = new T.Vector3(...b);
  const mid = v.clone().lerp(dest, .5);
  const line = drum(p, f, r, v.distanceTo(dest), mid.x, mid.y, mid.z, top, n);
  line.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dest.sub(v).normalize());
  return line;
}

export function pipe(p: Parent, f: Finish, r: number, path: XYZ[], closed = false, n = 10) {
  const curve = new T.CatmullRomCurve3(path.map(q => new T.Vector3(...q)), closed);
  return mesh(p, f, new T.TubeGeometry(curve, Math.max(12, path.length * 5), r, n, closed));
}

/** Bevelled silhouette. Drawing units include the core, not the projecting lips. */
export function cut(p: Parent, f: Finish, points: XY[], d: number, x = 0, y = 0, z = 0, bevel = .012) {
  const outline = new T.Shape(points.map(q => new T.Vector2(...q)));
  const g = new T.ExtrudeGeometry(outline, { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  return mesh(p, f, g.translate(0, 0, -d / 2), x, y, z);
}

export function lozenge(p: Parent, f: Finish, w: number, h: number, x: number, y: number, z: number, d = .018) {
  return cut(p, f, [[-w, 0], [0, h], [w, 0], [0, -h]], d, x, y, z, Math.min(w * .1, h * .1, d * .4, .008));
}

export function repeat(count: number, build: (angle: number, i: number) => void, offset = 0) {
  for (let i = 0; i < count; i++) build(tau * i / count + offset, i);
}

/** Varying radius along a spline, with facets polished together. */
export function horn(p: Parent, f: Finish, path: XYZ[], radii: number[], slices = 22) {
  const curve = new T.CatmullRomCurve3(path.map(q => new T.Vector3(...q)));
  const n = path.length * 6;
  const frames = curve.computeFrenetFrames(n, false);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = curve.getPointAt(t), u = t * (radii.length - 1), k = Math.floor(u);
    const r = T.MathUtils.lerp(radii[k]!, radii[k + 1] ?? radii[k]!, u - k);
    for (let j = 0; j < slices; j++) {
      const a = j / slices * tau;
      const v = c.clone().addScaledVector(frames.normals[i]!, Math.cos(a) * r).addScaledVector(frames.binormals[i]!, Math.sin(a) * r);
      pos.push(v.x, v.y, v.z);
      uv.push(j / slices, t);
      if (i === n) continue;
      const b = i * slices + j, e = i * slices + (j + 1) % slices;
      idx.push(b, e, b + slices, e, e + slices, b + slices);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return mesh(p, f, geo);
}

function batch(root: T.Group, mobile: Set<T.Group>): void {
  const packs = new Map<T.Material, T.BufferGeometry[]>();
  const moveable: T.Group[] = [];
  const visit = (item: T.Object3D, parent: T.Matrix4) => {
    item.updateMatrix();
    const local = parent.clone().multiply(item.matrix);
    if (item instanceof T.Group && mobile.has(item)) {
      // Animated pivots are always created at the root of their rigid assembly.
      local.decompose(item.position, item.quaternion, item.scale);
      moveable.push(item);
      batch(item, mobile);
      return;
    }
    if (item instanceof T.Mesh) {
      const geo: T.BufferGeometry = item.geometry;
      const list = packs.get(item.material) ?? [];
      list.push(geo.applyMatrix4(local));
      packs.set(item.material, list);
    }
    for (const child of item.children) visit(child, local);
  };
  const id = new T.Matrix4();
  for (const child of root.children) visit(child, id);
  root.clear();
  for (const [material, list] of packs) {
    // Keep indexed surfaces indexed. Flattening the rings and the lathed profiles
    // multiplies the number of transformed vertices and the size of every upload.
    if (list.length > 1 && list.some(g => g.index)) {
      for (const g of list) {
        if (g.index) continue;
        const n = g.getAttribute('position').count;
        const ids = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
        for (let i = 0; i < n; i++) ids[i] = i;
        g.setIndex(new T.BufferAttribute(ids, 1));
      }
    }
    const geometry = list.length === 1 ? list[0]! : mergeGeometries(list, false);
    if (!geometry) throw new Error('Parti incompatibili nel modello del tavolo');
    const m = mesh(root, material, geometry);
    if (material.transparent) m.renderOrder = material.blending === T.AdditiveBlending ? 4 : 2;
  }
  for (const item of moveable) root.add(item);
}

function microfinish() {
  const n = 256, pixels = new Uint8Array(n * n * 4);
  let seed = 147;
  const draw = () => ((seed = Math.imul(1664525, seed) + 1013904223 | 0) >>> 0) / 4294967296;
  for (let y = 0; y < n; y++) {
    const brush = draw();
    for (let x = 0; x < n; x++) {
      const noise = draw(), i = (y * n + x) * 4;
      pixels[i] = 112 + brush * 28 + noise * 8;
      pixels[i + 1] = 160 + brush * 68 + noise * 26;
      pixels[i + 2] = 255;
      pixels[i + 3] = 255;
    }
  }
  const tex = new T.DataTexture(pixels, n, n);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export class Workshop {
  readonly root = new T.Group();
  /** One public reading, such as the selected premium, life count or streak. */
  result: number | null = null;
  boss: string | null = null;
  private materials = new Set<T.Material>();
  private maps = new Set<T.Texture>();
  private mobile = new Set<T.Group>();
  private drives: Drive[] = [];
  private contact?: T.MeshBasicMaterial;
  private shine?: T.MeshBasicMaterial;
  private grain = this.map(microfinish());
  readonly gold = this.alloy('#ffbc60', .89, .32);
  readonly bright = this.alloy('#ffe5a7', .84, .235);
  readonly bronze = this.alloy('#a06437', .82, .45);
  readonly steel = this.alloy('#a2bacd', .88, .29);
  readonly iron = this.alloy('#334251', .78, .43);
  readonly black = this.alloy('#13191e', .58, .48);
  readonly ivory = this.alloy('#ffebc1', .12, .34);
  readonly red = this.alloy('#be1626', .35, .27);
  readonly blue = this.alloy('#1559ba', .35, .27);
  readonly tone: T.MeshStandardMaterial;
  readonly lacquer: T.MeshStandardMaterial;
  readonly jewel: T.MeshStandardMaterial;
  readonly lamp: T.MeshBasicMaterial;

  constructor(readonly shade: string, readonly light: string) {
    this.tone = this.alloy(shade, .37, .31);
    this.lacquer = this.alloy(new T.Color(shade).multiplyScalar(.31), .48, .29);
    this.jewel = this.alloy(new T.Color(shade).multiplyScalar(1.7), .53, .2);
    this.jewel.emissive.set(shade).multiplyScalar(.42);
    this.lamp = this.flat(light, 2.1);
  }

  keep<M extends T.Material>(m: M): M {
    this.materials.add(m);
    return m;
  }

  private map<M extends T.Texture>(m: M): M {
    this.maps.add(m);
    return m;
  }

  alloy(color: T.ColorRepresentation, metalness = .8, roughness = .35) {
    return this.keep(new T.MeshStandardMaterial({ color, metalness, roughness, roughnessMap: this.grain, bumpMap: this.grain, bumpScale: .003 }));
  }

  flat(color: string, power = 1) {
    return this.keep(new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power) }));
  }

  canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
    const el = document.createElement('canvas');
    el.width = w; el.height = h;
    const g = el.getContext('2d')!;
    draw(g);
    const t = this.map(new T.CanvasTexture(el));
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /** Broad contact patch underneath a foot or stack. It also occludes the studio
   * reflection, which a directional shadow map alone cannot do. */
  foot(p: Parent, width: number, depth: number, x = 0, z = 0, y = -1.208) {
    if (!this.contact) {
      const map = this.canvas(96, 96, g => {
        const gradient = g.createRadialGradient(48, 48, 0, 48, 48, 48);
        gradient.addColorStop(0, '#fff');
        gradient.addColorStop(.51, '#ffffffec');
        gradient.addColorStop(.68, '#ffffff9e');
        gradient.addColorStop(.84, '#ffffff36');
        gradient.addColorStop(1, '#ffffff00');
        g.fillStyle = gradient;
        g.fillRect(0, 0, 96, 96);
      });
      this.contact = this.keep(new T.MeshBasicMaterial({
        map, color: 0x080404, opacity: .93, transparent: true, depthWrite: false,
      }));
    }
    mesh(p, this.contact, new T.PlaneGeometry(width, depth), x, y, z).rotation.x = -pi / 2;
  }

  /** Brief diffraction on a specific engraved corner. The point rides its actual
   * hinge so it disappears behind the object when the case is turned around. */
  glint(p: Parent, x: number, y: number, z: number, size: number, phase = 0) {
    if (!this.shine) {
      const map = this.canvas(128, 128, g => {
        g.translate(64, 64);
        const light = g.createRadialGradient(0, 0, 0, 0, 0, 64);
        light.addColorStop(0, '#fff');
        light.addColorStop(.16, '#ffffffb0');
        light.addColorStop(.46, '#ffffff39');
        light.addColorStop(1, '#ffffff00');
        g.fillStyle = light;
        for (const ratio of [.064, .052]) {
          g.rotate(pi / 2);
          g.save();
          g.scale(1, ratio);
          g.fillRect(-64, -64, 128, 128);
          g.restore();
        }
        g.scale(.328, .328);
        g.fillRect(-64, -64, 128, 128);
      });
      this.shine = this.keep(new T.MeshBasicMaterial({
        map, color: new T.Color('#fff0cc').multiplyScalar(3.9), transparent: true,
        depthWrite: false, blending: T.AdditiveBlending,
      }));
    }
    const node = this.pivot(p, x, y, z);
    mesh(node, this.shine, new T.PlaneGeometry(size, size));
    const axis = new T.Vector3(0, 0, 1);
    const rest = new T.Quaternion(), spin = new T.Quaternion();
    let mounted = false;
    this.animate((t, engage, arrival) => {
      if (!mounted) { rest.copy(node.quaternion); mounted = true; }
      const lobe = Math.max(0, Math.cos((t - phase) * .989)) ** 22;
      node.visible = !isReducedMotion() && preferences.graphics.flashes > 0 && lobe > .01;
      if (!node.visible) return;
      node.scale.setScalar(lobe * (.94 + .24 * engage) * arrival * preferences.graphics.flashes / 100);
      node.quaternion.copy(rest).multiply(spin.setFromAxisAngle(axis, t * .95));
    });
  }

  /** Raised enamel lettering, cut out at the edges rather than printed on an opaque rectangle. */
  type(p: Parent, text: string | (() => string), w: number, h: number, x: number, y: number, z: number, f: T.MeshStandardMaterial = this.bright) {
    let legend = typeof text === 'string' ? text : text();
    const print = (g: CanvasRenderingContext2D) => {
      g.clearRect(0, 0, 512, 256);
      g.save();
      g.fillStyle = '#fff';
      g.font = '900 215px "Archivo Variable", system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      g.translate(256, 142);
      const width = 478 / g.measureText(legend).width;
      g.scale(typeof text === 'string' ? width : Math.min(width, 1.32), 1);
      g.fillText(legend, 0, 0);
      g.restore();
    };
    const map = this.canvas(512, 256, print);
    // Keep the batched geometry and its texture. A new bid only changes the ink.
    if (typeof text === 'function') this.animate(() => {
      const next = text();
      if (next === legend) return;
      legend = next;
      print(map.image.getContext('2d')!);
      map.needsUpdate = true;
    });
    const ink = this.keep(new T.MeshStandardMaterial({ map, color: f.color, metalness: .65, roughness: .36, alphaTest: .3 }));
    return mesh(p, ink, new T.PlaneGeometry(w, h), x, y, z);
  }

  wash(p: Parent, color: string, size: number, x: number, y: number, z: number, gain = 1, shadow = false) {
    const map = this.canvas(128, 128, g => {
      const pool = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      pool.addColorStop(0, '#fff'); pool.addColorStop(.24, '#ffffffaa');
      pool.addColorStop(.57, '#ffffff35'); pool.addColorStop(1, '#ffffff00');
      g.fillStyle = pool;
      g.fillRect(0, 0, 128, 128);
    });
    const m = this.keep(new T.MeshBasicMaterial({ map, color, transparent: true, opacity: gain, depthWrite: false, blending: shadow ? T.NormalBlending : T.AdditiveBlending }));
    return mesh(p, m, new T.PlaneGeometry(size, size), x, y, z);
  }

  pivot(p: Parent = this.root, x = 0, y = 0, z = 0) {
    const g = group(p, x, y, z);
    this.mobile.add(g);
    return g;
  }

  animate(fn: Drive) { this.drives.push(fn); }
  build() { batch(this.root, this.mobile); }
  step(time: number, engage: number, arrival: number, action = 1) {
    for (const fn of this.drives) fn(time, engage, arrival, action);
  }
  dispose() {
    this.root.removeFromParent();
    this.root.traverse(o => { if (o instanceof T.Mesh) o.geometry.dispose(); });
    for (const m of this.materials) m.dispose();
    for (const t of this.maps) t.dispose();
    this.materials.clear();
    this.maps.clear();
    this.drives.length = 0;
    this.mobile.clear();
    this.root.clear();
  }
}
