import * as THREE from 'three/webgpu';
import type { Vec3In } from '../../particles';
import { parts, strand } from './miniature';
import { hand } from './hand';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  embers,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  poly,
  popIn,
  prop,
  radial,
  shapeGeo,
  smoke,
  solidMat,
  sparks,
  spriteMat,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — delta 2026-12-08, set "slash" (part A; see ../kit.ts for the contract).
 * The slash archetype already carves three crescent arcs, an X-brand on the pedestal and a chiburi flick, and
 * fires `sig` at 0.40 s with the slab dashing into its rest pose: every signature here brings the character's
 * OWN steel (or gag) around it — 3D blades and props, canvas glyphs, words. The helpers below are shared with
 * part B (delta-slash-b.ts).
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

export const TAU = Math.PI * 2;
export type Pt = readonly [number, number];
export const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Camera-aligned group in the slab's screen plane (local x = right, y = up, z = toward the camera). */
export function stage(s: Sig, x: number, y: number, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Child pivot at local (x, y, z), turned `rz` in its parent's plane. */
export function pivot(s: Sig, parent: THREE.Object3D, x = 0, y = 0, z = 0, rz = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  g.position.set(x, y, z);
  g.rotation.z = rz;
  return g;
}

/** Orient a top-level object like the camera, turned `rz` in the screen plane. */
export function faceCam(s: Sig, obj: THREE.Object3D, rz = 0): void {
  obj.quaternion.copy(s.fx.camera.quaternion);
  if (rz) obj.rotateZ(rz);
}

/** World position of a local point of `obj` (read now). */
export function worldOf(obj: THREE.Object3D, x: number, y: number, z = 0, out = new THREE.Vector3()): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return obj.localToWorld(out.set(x, y, z));
}

/** Unit direction in the slab's screen plane. */
export function dirOf(s: Sig, x: number, y: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z).normalize();
}

/** Point on the pedestal top: x along the screen's right, z toward the camera (flattened). */
export function floorPt(s: Sig, x: number, z: number, lift = 0.012): THREE.Vector3 {
  const f = s.toCam.clone().setY(0);
  if (f.lengthSq() < 1e-6) f.set(0, 0, 1);
  f.normalize();
  const r = s.right.clone().setY(0).normalize();
  return s.disc.clone().addScaledVector(r, x).addScaledVector(f, z).setY(s.disc.y + lift);
}

/** Extruded outline + the offset that puts its vertices back where `pts` drew them (shapeGeo re-centres). */
export function extrudeGeo(pts: readonly Pt[], depth = 0.03, bevel = 0): { geo: THREE.ExtrudeGeometry; cx: number; cy: number } {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { geo: shapeGeo(pts, depth, bevel), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

export function extrude(s: Sig, parent: THREE.Object3D, pts: readonly Pt[], mat: THREE.Material, depth = 0.03, bevel = 0): THREE.Mesh {
  const { geo, cx, cy } = extrudeGeo(pts, depth, bevel);
  const m = prop(s, geo, mat, undefined, parent);
  m.position.set(cx, cy, 0);
  return m;
}

/** Blade outline from the guard (y = 0) to the tip (y = len); `curve` bends it toward the spine (−x) like a katana. */
export function bladePts(len: number, w: number, curve = 0, tip = w * 1.4, taper = 0.2): Pt[] {
  const N = curve ? 6 : 1;
  const body = len - tip;
  const edge: Pt[] = [];
  const spine: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const off = -curve * u * u;
    const hw = (w / 2) * (1 - taper * u);
    edge.push([off + hw, u * body]);
    spine.push([off - hw, u * body]);
  }
  const hwEnd = (w / 2) * (1 - taper);
  return [...edge, [-curve * 1.12 - hwEnd * 0.5, len], ...spine.reverse()];
}

export interface SwordSpec {
  len: number;
  w: number;
  curve?: number;
  tip?: number;
  taper?: number;
  depth?: number;
  steel?: string;
  metal?: number;
  rough?: number;
  emissive?: string;
  glowI?: number;
  guard?: 'disc' | 'bar' | 'none';
  guardW?: number;
  guardColor?: string;
  grip?: string;
  gripLen?: number;
  gripR?: number;
}

/** A sword in `parent`'s plane: guard at the origin, blade along +y (edge on +x), grip along −y. ≤ 3 meshes. */
export function sword(s: Sig, parent: THREE.Object3D, o: SwordSpec): { g: THREE.Group; steel: THREE.MeshStandardNodeMaterial } {
  const g = s.fx.add(new THREE.Group(), parent);
  const steel = solidMat(s, o.steel ?? '#D6DCE4', {
    metal: o.metal ?? 0.95,
    rough: o.rough ?? 0.2,
    emissive: o.emissive,
    emissiveIntensity: o.glowI ?? 0.5,
  });
  extrude(s, g, bladePts(o.len, o.w, o.curve, o.tip, o.taper), steel, o.depth ?? 0.022, 0.004);
  const guard = o.guard ?? 'bar';
  if (guard !== 'none') {
    const gw = o.guardW ?? o.w * 2.4;
    const geo = guard === 'disc' ? new THREE.CylinderGeometry(gw / 2, gw / 2, 0.03, 20) : new THREE.BoxGeometry(gw, 0.045, 0.06);
    prop(s, geo, solidMat(s, o.guardColor ?? '#3A332B', { metal: 0.8, rough: 0.35 }), [0, 0, 0], g);
  }
  const gl = o.gripLen ?? 0.24;
  const r = o.gripR ?? 0.028;
  prop(s, new THREE.CylinderGeometry(r, r, gl, 10), solidMat(s, o.grip ?? '#1E1B19', { metal: 0.1, rough: 0.8 }), [0, -gl / 2 - 0.02, 0], g);
  return { g, steel };
}

/** Lightsaber: hilt at the origin, blade group (scale.y 0 → 1 to ignite) along +y. 4 meshes. */
export function lightsaber(s: Sig, parent: THREE.Object3D, color: string, len = 1.05, coreI = 3.2, haloO = 0.55, hilt = '#C4C8CE'): { g: THREE.Group; blade: THREE.Group } {
  const g = s.fx.add(new THREE.Group(), parent);
  prop(s, new THREE.CylinderGeometry(0.03, 0.034, 0.26, 14), solidMat(s, hilt, { metal: 0.95, rough: 0.22 }), [0, -0.13, 0], g);
  prop(s, new THREE.CylinderGeometry(0.037, 0.037, 0.08, 14), solidMat(s, '#17171A', { metal: 0.5, rough: 0.55 }), [0, -0.18, 0], g);
  const blade = s.fx.add(new THREE.Group(), g);
  const core = new THREE.CylinderGeometry(0.014, 0.016, len, 10);
  core.translate(0, len / 2, 0);
  const halo = new THREE.CylinderGeometry(0.04, 0.046, len + 0.03, 14);
  halo.translate(0, len / 2, 0);
  prop(s, core, glowMat(s, '#FFFFFF', { intensity: coreI }).material, undefined, blade);
  prop(s, halo, glowMat(s, color, { intensity: 2.6, opacity: haloO }).material, undefined, blade);
  blade.scale.set(1, 0.001, 1);
  return { g, blade };
}

export interface PlaneH {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicNodeMaterial;
  tex: THREE.CanvasTexture;
}

/** Canvas-drawn plane inside `parent` (not billboarded: it follows its parent). Pass a texture to share one. */
export function plane(
  s: Sig,
  parent: THREE.Object3D,
  src: Draw | THREE.CanvasTexture,
  o: { w: number; aspect?: number; px?: number; blend?: 'add' | 'alpha'; color?: THREE.ColorRepresentation; opacity?: number; at?: Vec3In; geo?: THREE.BufferGeometry },
): PlaneH {
  const aspect = o.aspect ?? 1;
  const tex = src instanceof THREE.CanvasTexture ? src : canvasTex(s, src, o.px ?? 256, aspect);
  const mat = spriteMat(s, tex, { blend: o.blend, color: o.color, opacity: o.opacity ?? 1 });
  const mesh = prop(s, o.geo ?? new THREE.PlaneGeometry(o.w, o.w * aspect), mat, o.at, parent);
  mesh.renderOrder = 30;
  return { mesh, mat, tex };
}

/** Billboarded group at `at` holding one canvas plane (shared texture friendly). */
export function card(
  s: Sig,
  at: THREE.Vector3,
  src: Draw | THREE.CanvasTexture,
  o: { w: number; aspect?: number; px?: number; blend?: 'add' | 'alpha'; color?: THREE.ColorRepresentation; opacity?: number },
): { g: THREE.Group } & PlaneH {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(at);
  s.billboard(g);
  return { g, ...plane(s, g, src, o) };
}

/** Top or bottom half of a w × h plane, UVs cropped to match (one texture, two halves that can separate). */
export function halfPlane(w: number, h: number, top: boolean): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h / 2);
  g.translate(0, top ? h / 4 : -h / 4, 0);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, top ? 0.5 + uv.getY(i) * 0.5 : uv.getY(i) * 0.5);
  return g;
}

/** Plane whose left edge sits at x = 0 (flags, banners: scale.x unfurls it from the pole). */
export function leftPlane(w: number, h: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  g.translate(w / 2, 0, 0);
  return g;
}

/**
 * A lit ribbon trailing behind a moving head: the head is sampled every frame and the body follows its history.
 * Width runs along `side` (world). No per-frame allocation.
 */
export function strip(
  s: Sig,
  o: { n: number; width: number; mat: THREE.Material; head: (out: THREE.Vector3) => void; side?: THREE.Vector3; taper?: number },
): THREE.Mesh {
  const n = o.n;
  const pts = Array.from({ length: n }, () => new THREE.Vector3());
  const geo = new THREE.PlaneGeometry(1, 1, n - 1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  nor.setUsage(THREE.DynamicDrawUsage);
  const mesh = prop(s, geo, o.mat);
  const side = (o.side ?? s.up).clone().normalize();
  const head = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const taper = o.taper ?? 0.75;
  let primed = false;
  const un = s.fx.onUpdate(() => {
    if (!mesh.parent) {
      un();
      return;
    }
    o.head(head);
    if (!primed) {
      for (const p of pts) p.copy(head);
      primed = true;
    }
    for (let i = n - 1; i > 0; i--) pts[i]!.copy(pts[i - 1]!);
    pts[0]!.copy(head);
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      tan.subVectors(pts[Math.max(0, i - 1)]!, pts[Math.min(n - 1, i + 1)]!);
      nrm.crossVectors(tan, side);
      if (nrm.lengthSq() < 1e-10) nrm.copy(s.toCam);
      else nrm.normalize();
      const w = o.width * 0.5 * (1 - taper * (i / (n - 1)));
      pos.setXYZ(i, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      pos.setXYZ(n + i, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
      nor.setXYZ(i, nrm.x, nrm.y, nrm.z);
      nor.setXYZ(n + i, nrm.x, nrm.y, nrm.z);
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  });
  return mesh;
}

/**
 * A ribbon rebuilt every frame from `at(f)` (f = 0 at the root → 1 at the tip), so it keeps its full length while
 * held still. Width runs along `side` (or, without one, across the path facing the camera), tapering to the tip.
 */
export function rope(
  s: Sig,
  o: { n: number; width: number; mat: THREE.Material; at: (f: number, out: THREE.Vector3) => void; side?: THREE.Vector3; taper?: number },
): THREE.Mesh {
  const n = o.n;
  const pts = Array.from({ length: n }, () => new THREE.Vector3());
  const geo = new THREE.PlaneGeometry(1, 1, n - 1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  nor.setUsage(THREE.DynamicDrawUsage);
  const mesh = prop(s, geo, o.mat);
  const fixed = o.side?.clone().normalize() ?? null;
  const side = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const taper = o.taper ?? 0.6;
  const build = () => {
    for (let i = 0; i < n; i++) o.at(i / (n - 1), pts[i]!);
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      tan.subVectors(pts[Math.min(n - 1, i + 1)]!, pts[Math.max(0, i - 1)]!);
      if (fixed) side.copy(fixed);
      else {
        side.crossVectors(tan, s.toCam);
        if (side.lengthSq() < 1e-10) side.copy(s.up);
        else side.normalize();
      }
      nrm.crossVectors(tan, side);
      if (nrm.lengthSq() < 1e-10) nrm.copy(s.toCam);
      else nrm.normalize();
      const w = o.width * 0.5 * (1 - taper * (i / (n - 1)));
      pos.setXYZ(i, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      pos.setXYZ(n + i, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
      nor.setXYZ(i, nrm.x, nrm.y, nrm.z);
      nor.setXYZ(n + i, nrm.x, nrm.y, nrm.z);
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  };
  build();
  const un = s.fx.onUpdate(() => {
    if (!mesh.parent) {
      un();
      return;
    }
    build();
  });
  return mesh;
}

/** Cubic Bézier through four world points. */
export function bez(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u: number, out: THREE.Vector3): THREE.Vector3 {
  const iu = 1 - u;
  const k0 = iu * iu * iu;
  const k1 = 3 * iu * iu * u;
  const k2 = 3 * iu * u * u;
  const k3 = u * u * u;
  return out.set(
    a.x * k0 + b.x * k1 + c.x * k2 + d.x * k3,
    a.y * k0 + b.y * k1 + c.y * k2 + d.y * k3,
    a.z * k0 + b.z * k1 + c.z * k2 + d.z * k3,
  );
}

/** A path follower (invisible) for ribbon trails: moves along a cubic Bézier between t and t + dur. */
export function lash(s: Sig, pts: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], t: number, dur: number, ease: string): THREE.Object3D {
  const tip = new THREE.Object3D();
  const st = { u: 0 };
  bez(pts[0], pts[1], pts[2], pts[3], 0, tip.position);
  s.tl.to(st, { u: 1, duration: dur, ease, onUpdate: () => void bez(pts[0], pts[1], pts[2], pts[3], st.u, tip.position) }, t);
  return tip;
}

/** Ribbon trail along a Bézier path (whips, sword sweeps), started at t and faded at t + dur + linger. */
export function whip(
  s: Sig,
  pts: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3],
  o: { t?: number; dur?: number; ease?: string; color: THREE.ColorRepresentation; width?: number; length?: number; intensity?: number; linger?: number },
): THREE.Object3D {
  const t = o.t ?? 0;
  const dur = o.dur ?? 0.2;
  const tip = lash(s, pts, t, dur, o.ease ?? 'power2.in');
  let stop: ((fade?: number) => void) | null = null;
  s.at(t, () => {
    stop = s.fx.trail(tip, { color: o.color, width: o.width ?? 0.06, length: o.length ?? 14, intensity: o.intensity ?? 2 });
  });
  s.at(t + dur + (o.linger ?? 0.08), () => stop?.(0.15));
  return tip;
}

export function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Pop a group from `from` (screen offset in slab units) to its current position, then hold. */
export function dropIn(s: Sig, obj: THREE.Object3D, dx: number, dy: number, t = 0, dur = 0.14, ease = 'power3.in'): void {
  const to = obj.position.clone();
  const from = to.clone().addScaledVector(s.right, dx).addScaledVector(s.up, dy);
  obj.position.copy(from);
  s.tl.to(obj.position, { x: to.x, y: to.y, z: to.z, duration: dur, ease }, t);
}

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ═══ COMMON — one crisp idea ═══ */

  // Casca — the Band of the Hawk war banner slams down beside the slab and snaps open: the white hawk on black.
  casca: (s) => {
    const B = stage(s, -1.12, 0.3, -0.02);
    prop(s, new THREE.CylinderGeometry(0.014, 0.014, 1.3, 8), solidMat(s, '#5B4632', { metal: 0.15, rough: 0.7 }), [0, 0, 0], B);
    prop(s, new THREE.ConeGeometry(0.03, 0.1, 8), solidMat(s, '#C3C8D0', { metal: 0.95, rough: 0.2 }), [0, 0.7, 0], B);
    const fw = 0.5;
    const fh = 0.6;
    const flag = plane(
      s,
      B,
      (c, w, h) => {
        // tattered black field with a pale hawk spreading its wings
        poly(c, [[0, 0], [w, 0], [w * 0.96, h * 0.82], [w * 0.8, h * 0.74], [w * 0.68, h], [w * 0.5, h * 0.84], [w * 0.3, h * 0.97], [w * 0.14, h * 0.86], [0, h]], { fill: '#15171C', stroke: '#5B2F22', lineWidth: 5 });
        const cx = w * 0.5;
        const cy = h * 0.42;
        const k = w * 0.42;
        const hawk: Pt[] = [
          [0, -0.42], [0.06, -0.34], [0.05, -0.2], [0.22, -0.3], [0.5, -0.46], [0.95, -0.5], [0.7, -0.32], [0.86, -0.26], [0.56, -0.12],
          [0.7, -0.06], [0.36, 0.02], [0.12, 0.08], [0.14, 0.3], [0.22, 0.56], [0, 0.42], [-0.22, 0.56], [-0.14, 0.3], [-0.12, 0.08],
          [-0.36, 0.02], [-0.7, -0.06], [-0.56, -0.12], [-0.86, -0.26], [-0.7, -0.32], [-0.95, -0.5], [-0.5, -0.46], [-0.22, -0.3], [-0.05, -0.2], [-0.06, -0.34],
        ];
        poly(c, hawk.map(([x, y]) => [cx + x * k, cy + y * k] as const), { fill: '#E9E4D8' });
      },
      { w: fw, aspect: fh / fw, blend: 'alpha', geo: leftPlane(fw, fh) },
    );
    flag.mesh.position.set(0.012, 0.36, 0);
    flag.mesh.scale.x = 0.001;
    dropIn(s, B, 0, 1.6, 0, 0.13);
    s.tl.to(flag.mesh.scale, { x: 1, duration: 0.2, ease: 'back.out(1.8)' }, 0.14);
    s.tl.to(flag.mesh.rotation, { y: 0.32, duration: 0.11, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.32);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.7 }));
    s.at(0.13, () => {
      s.fx.sfx('card_place', { volume: 0.4, rate: 1.3 });
      s.fx.shake(0.07);
      const foot = s.p(-1.12, -0.35, -0.02);
      sparks(s, foot, { color: ['#FFF4E0', '#C3C8D0'], count: 10, speed: [1, 2.5] });
      smoke(s, foot, { count: 5, color: ['#8C877F', '#6A665F'], size: [0.1, 0.18] });
    });
    s.at(0.3, () => flakes(s, s.p(-0.85, 0.75, 0), { color: ['#F2F2F0', '#D8D4CC'], shape: 'feather', count: 12, dir: s.right, cone: 0.9, speed: [0.4, 1.1], gravity: 0.5, size: [0.05, 0.09] }));
    s.drop(B, 0.9, 0.22);
  },

  // Arthur Boyle — the plasma Excalibur crackles alight… and the self-crowned knight points the wrong way: "DESTRA!" ←
  'arthur-boyle': (s) => {
    const x = s.fx.camera.aspect < 0.78 ? 0.846 : 0.993;
    const S = stage(s, x, -0.455, 0.141);
    const pv = pivot(s, S, 0, 0, 0, -0.433);
    const gold = parts(s, pv);
    gold.rod('#263358', [0, -0.314, 0], [0, 0.019, 0], 0.046, 0.042);
    for (let i = 0; i < 5; i++)
      gold.ring(i % 2 ? '*#D8B264' : '*#536494', [0, -0.078 - 0.051 * i, 0], 0.044, 0.009).rotation.x = 1.728;
    gold.rod('*#E7B853', [0, -0.319, 0], [0, -0.289, 0], 0.077, 0.051);
    gold.part(new THREE.OctahedronGeometry(0.078), '*#F2C34E', [0, -0.356, 0]);
    for (const sign of [-1, 1]) {
      const wing = gold.cut('*#E9B545', [sign * 0.104, 0.021, 0], [[0, 0.014], [0.137, 0.026],
        [0.214, 0.102], [0.19, -0.011], [0.078, -0.063], [0, -0.044]], 0.074);
      wing.rotation.y = sign < 0 ? Math.PI : 0;
      gold.ball('#EAF9FF', [0.158 * sign, 0.011, 0.041], [0.019, 0.026, 0.008]);
    }
    gold.box('*#FFE497', [0, 0, 0.051], [0.128, 0.128, 0.026]).rotation.z = Math.PI / 4;
    gold.box('#1273CF', [0, 0, 0.069], [0.081, 0.081, 0.016]).rotation.z = Math.PI / 4;
    const blade = new THREE.Group();
    pv.add(blade);
    gold.cut('#2A95FF', [0, 0.547, 0], [[-0.073, 0], [-0.06, 0.906], [0, 1.072], [0.06, 0.906], [0.073, 0]], 0.036, blade);
    gold.cut('+#D4F5FF', [0, 0.517, 0.026], [[-0.026, 0], [-0.016, 0.903], [0, 1],
      [0.016, 0.903], [0.026, 0]], 0.013, blade);
    popIn(s, S, 0, 0.107);
    s.tl.fromTo(blade.scale, { y: 0.001 }, { y: 1, duration: 0.152, ease: 'power1.inOut' }, 0.039);
    s.tl.to(pv.rotation, { z: 0.278, duration: 0.24, ease: 'back.out(1.33)' }, 0.021);
    s.tl.to(pv.rotation, { z: -0.154, duration: 0.147, ease: 'sine.inOut' }, 0.319);
    s.tl.to(pv.rotation, { z: 0.267, duration: 0.182, ease: 'back.out(1.62)' }, 0.473);
    s.tl.to(blade.scale, { y: 0.001, duration: 0.108, ease: 'power2.in' }, 0.737);
    s.at(0.04, () => {
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.25 });
      s.fx.light(worldOf(pv, 0, 0.4, 0.1), { color: '#6FC3FF', intensity: 3.8, duration: 0.75 });
    });
    for (const t of [0.157, 0.302, 0.586]) {
      s.at(t, () => {
        s.fx.bolt(worldOf(pv, 0, 0.05, 0.02), worldOf(pv, 0, 0.95, 0.02), { color: '#BFE8FF', segments: 8, jitter: 0.136, duration: 0.117, width: 0.009, intensity: 1.813 });
        sparks(s, worldOf(pv, 0, 0.5 + s.rng() * 0.4, 0.02), { color: ['#FFFFFF', '#6FC3FF'], count: 6, speed: [1, 2.5] });
      });
    }
    // the gag: "RIGHT!" — with an arrow pointing left, and a hesitant wobble
    const sign = emblem(
      s,
      (c, w, h) => {
        text(c, 'DESTRA!', { x: w * 0.58, y: h * 0.5, size: h * 0.56, font: 'display', weight: 900, skew: -0.12, fill: '#E8C25A', stroke: '#1C2A44', lineWidth: 7 });
        poly(c, [[w * 0.03, h * 0.5], [w * 0.17, h * 0.2], [w * 0.17, h * 0.38], [w * 0.27, h * 0.38], [w * 0.27, h * 0.62], [w * 0.17, h * 0.62], [w * 0.17, h * 0.8]], { fill: '#6FC3FF', stroke: '#1C2A44', lineWidth: 5 });
      },
      { t: 0.3, w: 1.336, aspect: 0.3, px: 512, at: s.p(-0.289, 1.12, 0.06), blend: 'alpha', hold: 0.45 },
    );
    s.tl.to(sign.mesh.rotation, { z: 0.08, duration: 0.07, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.46);
    s.at(0.3, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.7 }));
    s.drop(S, 0.92, 0.05);
  },

  // Himmel — Frieren's flower-field spell in his memory: blue moonweed blooms all around the pedestal; "Himmel l'avrebbe fatto."
  himmel: (s) => {
    const tex = canvasTex(
      s,
      (c, w, h) => {
        c.strokeStyle = '#4E7A4A';
        c.lineWidth = w * 0.05;
        c.beginPath();
        c.moveTo(w / 2, h);
        c.quadraticCurveTo(w * 0.42, h * 0.75, w / 2, h * 0.45);
        c.stroke();
        poly(c, [[w * 0.5, h * 0.82], [w * 0.26, h * 0.68], [w * 0.47, h * 0.7]], { fill: '#5E8E58' });
        const cx = w / 2;
        const cy = h * 0.3;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU - Math.PI / 2;
          c.fillStyle = i % 2 ? '#7FA8E0' : '#9CC0F0';
          c.beginPath();
          c.ellipse(cx + Math.cos(a) * w * 0.15, cy + Math.sin(a) * w * 0.15, w * 0.14, w * 0.09, a, 0, TAU);
          c.fill();
        }
        radial(c, cx, cy, w * 0.09, [[0, '#FFFBE0'], [1, '#E8C85A']]);
      },
      128,
      1.6,
    );
    const N = 11;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU + 0.2;
      const base = floorPt(s, Math.cos(a) * (0.82 + (i % 2) * 0.12), Math.sin(a) * 0.5 + 0.08, 0);
      const f = card(s, base.addScaledVector(s.up, 0.1), tex, { w: 0.22, aspect: 1.6, blend: 'alpha' });
      f.mesh.position.y = 0.17;
      const t = 0.03 + (Math.sin(a) > 0 ? 0 : 0.05) + i * 0.018;
      popIn(s, f.g, t, 0.18, 0.85 + (i % 3) * 0.12);
      s.tl.to(f.mesh.rotation, { z: 0.12, duration: 0.18, yoyo: true, repeat: 3, ease: 'sine.inOut' }, t + 0.18);
      s.drop(f.g, 0.94, 0.24);
    }
    s.at(0.04, () => s.fx.sfx('rarity_rare', { volume: 0.35, rate: 1.3 }));
    s.at(0.25, () => {
      flakes(s, floorPt(s, 0, 0.2, 0.1), { color: ['#9CC0F0', '#7FA8E0', '#EEF1F6'], shape: 'feather', count: 18, spread: [0.9, 0.05, 0.4], speed: [0.4, 1], gravity: -0.3, size: [0.035, 0.06] });
      s.fx.light(floorPt(s, 0, 0.3, 0.3), { color: '#9CC0F0', intensity: 5, duration: 0.6 });
    });
    word(s, "Himmel l'avrebbe fatto.", { t: 0.34, font: 'serif', italic: true, weight: 700, fill: '#EEF1F6', halo: '#7FA8E0', w: 2.29, aspect: 0.17, stroke: '#163355', hold: 0.45 });
  },

  // Saito — Gatōtsu: the left hand sights along the flat, the blade drives one straight thrust across the frame: 悪・即・斬.
  'hajime-saito': (s) => {
    const S = stage(s, -1.0, -0.95, 0.32);
    const pv = pivot(s, S, -0.6, 0, 0, -Math.PI / 2);
    sword(s, pv, { len: 0.95, w: 0.06, curve: 0.025, tip: 0.1, guard: 'disc', guardW: 0.11, guardColor: '#2E2A26', grip: '#1C2438', gripLen: 0.24 });
    popIn(s, S, 0, 0.1);
    s.tl.to(pv.position, { x: -0.75, duration: 0.14, ease: 'power2.out' }, 0);
    s.tl.to(pv.position, { x: 1.25, duration: 0.09, ease: 'power4.in' }, 0.2);
    s.at(0, () => smoke(s, s.p(-1.05, 0.92, 0.05), { count: 4, color: ['#C9CCD1', '#9EA3A9'], size: [0.06, 0.12], rise: [0.2, 0.5], opacity: [0.2, 0.32] }));
    s.at(0.27, () => {
      const at = s.p(0.6, -0.95, 0.32);
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.5 });
      s.fx.slash(s.p(0.1, -0.95, 0.32), { angle: 0, length: 2.3, width: 0.03, color: '#DDF0FF', duration: 0.26, intensity: 3.6 });
      streaks(s, s.p(-0.3, -0.95, 0.32), s.right, { count: 14, spread: [0.6, 0.03, 0.03], color: ['#FFFFFF', '#8FC1E3'] });
      sparks(s, at, { color: ['#FFFFFF', '#8FC1E3'], count: 12, dir: s.right, cone: 0.5, speed: [3, 6] });
      s.fx.shock(at, { strength: 0.012, radius: 0.25, duration: 0.3 });
      s.fx.shake(0.1);
    });
    word(s, '悪・即・斬', { t: 0.3, font: 'cjk', weight: 900, fill: '#E8EEF4', stroke: '#1C2438', w: 1.3, hold: 0.42 });
    s.at(0.3, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 0.7 }));
    s.drop(S, 0.6, 0.12);
  },

  // Edward Kenway — the hidden blade snicks out of the bracer, and a fistful of gold doubloons spills: he's in it for the money.
  'edward-kenway': (s) => {
    const S = stage(s, 0.86, -0.42, 0.16);
    const arm = pivot(s, S, 0, 0, 0, -0.75);
    prop(s, new THREE.BoxGeometry(0.13, 0.3, 0.09), solidMat(s, '#4A3426', { metal: 0.15, rough: 0.75 }), [0, -0.12, 0], arm);
    prop(s, new THREE.BoxGeometry(0.14, 0.04, 0.1), solidMat(s, '#B89A5A', { metal: 0.85, rough: 0.3 }), [0, -0.02, 0], arm);
    const bl = pivot(s, arm, 0, 0, 0.05);
    extrude(s, bl, bladePts(0.36, 0.04, 0, 0.07, 0.15), solidMat(s, '#E3E7EC', { metal: 0.97, rough: 0.14 }), 0.012, 0.002);
    bl.scale.set(1, 0.001, 1);
    popIn(s, S, 0, 0.12);
    s.tl.to(bl.scale, { y: 1, duration: 0.05, ease: 'power4.out' }, 0.14);
    s.at(0.14, () => {
      s.fx.sfx('ui_click', { volume: 0.5, rate: 1.7 });
      glint(s, worldOf(bl, 0, 0.36, 0.02), { size: 0.22 });
    });
    // the doubloons
    const gold = solidMat(s, '#E3B84A', { metal: 1, rough: 0.25, emissive: '#7A5A14', emissiveIntensity: 0.5 });
    const coinGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.012, 18);
    for (let i = 0; i < 6; i++) {
      const coin = prop(s, coinGeo, gold);
      faceCam(s, coin, s.rng() * TAU);
      coin.rotateX(Math.PI / 2);
      const to = floorPt(s, 0.55 + s.rng() * 0.75, 0.15 + s.rng() * 0.45, 0.01);
      fly(s, coin, { from: s.p(0.78, -0.3, 0.2), to, t: 0.3 + i * 0.035, dur: 0.34, arc: 0.3 + s.rng() * 0.2, ease: 'power1.in', spin: [8 + i, 3, 11 - i] });
      s.drop(coin, 0.98, 0.2);
    }
    s.at(0.32, () => s.fx.sfx('mythic_coin', { volume: 0.35, rate: 1.25 }));
    s.at(0.66, () => sparks(s, floorPt(s, 0.9, 0.35, 0.05), { color: ['#FFE9A8', '#E3B84A'], count: 10, speed: [0.8, 2] }));
    s.drop(S, 0.86, 0.15);
  },

  /* ═══ RARE — two beats ═══ */

  // Akame — Murasame: one red cut, and the curse marks crawl over the wound; then she asks for seconds: a roast on the bone.
  akame: (s) => {
    const x = s.fit(1.052, 0.874);
    const S = stage(s, 0, 0, -0.29);
    const pv = pivot(s, S, -x, -0.424, 0.531, 0.322);
    sword(s, pv, { len: 1.09, w: 0.079, curve: 0.061, tip: 0.123, steel: '#B6BAC5', emissive: '#C8102E', glowI: 0.36, guard: 'disc', guardW: 0.144, guardColor: '#171222', grip: '#2A0A10', gripLen: 0.297 });
    const mark = parts(s, pv);
    mark.ring('*#AA3041', [0, -0.013, 0], 0.153, 0.011).rotation.x = 1.571;
    for (let i = 0; i < 6; i++) {
      const y = -0.064 - i * 0.041;
      mark.ring('#962943', [0, y, 0], 0.033, 0.009).rotation.x = 1.202;
      mark.box('*#C9AF79', [0, y + 0.006, 0.036], [0.016, 0.016, 0.007]).rotation.z = 0.786;
    }
    const edge = mark.cut('+#E7102F', [0.003, 0.524, 0.024], [[0.032, 0], [0.039, 0], [-0.031, 0.989], [-0.082, 1.067], [-0.046, 0.962]], 0.005);
    edge.rotation.z = -0.022;
    popIn(s, S, 0, 0.103, 1, 'power1.out');
    // Murasame passes behind the portrait, strikes the seal on the
    // far side, and rebounds into a vertical guard.
    s.tl.to(pv.position, { x: 0.161, y: -0.212, z: 0.021, duration: 0.129, ease: 'power2.in' }, 0.071);
    s.tl.to(pv.rotation, { z: -1.213, duration: 0.139, ease: 'power2.in' }, 0.061);
    s.tl.to(pv.position, { x: -0.915, y: -0.433, z: -0.081, duration: 0.224, ease: 'power1.inOut' }, 0.217);
    s.tl.to(pv.rotation, { z: 0.164, y: 0.411, duration: 0.282, ease: 'power2.out' }, 0.237);
    const cutAt = s.p(x, 0.21, 0.084);
    s.at(0.2, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.35 });
      s.fx.slash(cutAt, { angle: -0.7, length: 1.3, width: 0.03, color: '#FF3B4A', duration: 0.3, intensity: 3.6 });
      sparks(s, cutAt, { color: ['#FFFFFF', '#C8102E'], count: 14 });
      s.fx.light(cutAt, { color: '#C8102E', intensity: 8, duration: 0.35 });
    });
    // Each curse vein sprouts from the contact. Short barbs bud out at
    // the bends once the travelling tip has reached them.
    const tree = stage(s, x, 0.21, 0.101);
    const curse = parts(s, tree);
    const pulse = glowMat(s, '#F72E3C', { intensity: 1.717 });
    for (let j = 0; j < 8; j++) {
      const root = pivot(s, tree, 0, 0, 0, j * TAU / 8 + s.rng() * 0.264);
      const points = [new THREE.Vector3()];
      for (let k = 1; k < 6; k++) {
        const last = points[k - 1]!;
        points.push(last.clone().add(new THREE.Vector3((s.rng() - 0.5) * 0.204, 0.091 + s.rng() * 0.026, 0.048 * Math.sin(k + j))));
      }
      const core = strand(s, root, pulse.material, 20);
      const branch = new THREE.CatmullRomCurve3(points);
      const progress = { travel: 0.001 };
      const grow = () => {
        for (let k = 0; k <= 20; k++) branch.getPoint(k / 20 * progress.travel, core.pts[k]!);
        core.bend(0.012);
      };
      grow();
      const start = 0.204 + (j % 4) * 0.024;
      s.tl.to(progress, { travel: 1, duration: 0.231, ease: 'power1.out', onUpdate: grow }, start);
      for (let k = 1; k < 6; k++) {
        const point = points[k]!, last = points[k - 1]!;
        const thorn = pivot(s, root, last.x, last.y, last.z + 0.008);
        curse.rod('#361926', [0, 0, 0], [point.x - last.x, point.y - last.y, point.z - last.z], 0.039 - 0.005 * k, 0.021 - k * 0.004, thorn);
        if (k % 2 === 0) curse.rod('#360E19', [0, 0, 0], [(j % 2 ? 1 : -1) * 0.093, 0.077, 0.008], 0.021, 0.001, thorn);
        popIn(s, thorn, start + k * 0.029, 0.067, 1, 'power1.out');
      }
    }
    popIn(s, tree, 0.198, 0.114, s.fit(1.126, 0.847), 'power2.out');
    s.tl.to(pulse.intensity, { value: 3.332, duration: 0.101, yoyo: true, repeat: 3 }, 0.354);
    s.tl.to(tree.scale, { x: 0.028, y: 0.028, z: 0.001, duration: 0.18, ease: 'power2.in' }, 0.737);
    s.drop(tree, 0.833, 0.119);
    // The roast turns to show three char lines, then a bite goes missing.
    const plate = stage(s, s.fit(-1.11, -0.881), 0.634, 0.139);
    const meat = pivot(s, plate, 0, 0, 0, -0.846);
    const grill = parts(s, meat);
    grill.rod('#F1E2BE', [0, -0.414, 0], [0, 0.174, 0], 0.054, 0.037);
    for (const d of [-1, 1]) grill.ball('#F6EED8', [0.046 * d, -0.431, 0], [0.088, 0.084, 0.077]);
    const cut = pivot(s, meat);
    grill.ball('#88411F', [0, 0.068, 0], [0.229, 0.278, 0.208], cut);
    grill.ball('#C26E31', [0.019, 0.094, 0.084], [0.205, 0.242, 0.156], cut);
    for (let i = 0; i < 3; i++) grill.ball('#632B1A', [-0.04, 0.02 + i * 0.081, 0.213], [0.129, 0.016, 0.025], cut).rotation.z = 0.327;
    const morsel = grill.ball('#A75227', [0.063, 0.266, -0.042], [0.149, 0.128, 0.143], cut);
    popIn(s, plate, 0.507, 0.149, s.fit(1.079, 0.962));
    s.tl.to(meat.rotation, { z: -0.407, y: 0.591, duration: 0.163, ease: 'back.out(1.451)' }, 0.514);
    s.tl.to(morsel.scale, { x: 0.001, z: 0.001, y: 0.001, duration: 0.048 }, 0.728);
    s.tl.to(cut.scale, { y: 0.753, duration: 0.094, ease: 'back.out(1.752)' }, 0.713);
    s.at(0.728, () => flakes(s, worldOf(morsel, 0, 0, 0), { count: 8, color: ['#FAAC6B', '#934923'], shape: 'square', gravity: 3.18, speed: [0.83, 1.77], spread: 0.143, size: [0.018, 0.033] }));
    s.drop(plate, 0.869, 0.122);
    s.at(0.6, () => {
      smoke(s, s.p(-0.85, 1.12, 0.1), { count: 4, color: ['#F2F2F0', '#D8DCE0'], size: [0.06, 0.12], rise: [0.3, 0.6], opacity: [0.25, 0.4] });
      s.fx.sfx('ui_click', { volume: 0.35, rate: 1.4 });
    });
    s.drop(S, 0.6, 0.15);
  },

  // Byakuya — "Chire": the blade scatters into a thousand pink petal-blades that wheel around the slab, then stream off as one.
  'byakuya-kuchiki': (s) => {
    const S = stage(s, -0.92, -0.45, 0.12);
    const pv = pivot(s, S, 0, 0, 0, 0.12);
    const k = sword(s, pv, { len: 0.95, w: 0.06, tip: 0.1, guard: 'disc', guardW: 0.12, guardColor: '#C9D3CC', grip: '#E9E4F0', gripLen: 0.22 });
    popIn(s, S, 0, 0.1);
    s.tl.to(k.g.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.16, ease: 'power2.in' }, 0.14);
    s.at(0.14, () =>
      flakes(s, s.p(-0.92, 0.05, 0.12), { color: ['#F29BBF', '#FFD6E6', '#FFFFFF'], shape: 'feather', blend: 'add', count: 22, spread: [0.05, 0.5, 0.05], speed: [0.6, 1.6], gravity: 0.2, size: [0.03, 0.05] }),
    );
    word(s, '散れ、千本桜', { t: 0.06, at: s.p(0, 1.15, 0.05), font: 'cjk', weight: 800, fill: '#FCE4EE', stroke: '#5A2A44', w: 1.4, hold: 0.36 });
    // the petal-blades
    const petal = canvasTex(
      s,
      (c, w, h) =>
        glow(c, '#FF9CC8', 6, () => {
          c.fillStyle = '#FFE4EF';
          c.beginPath();
          c.moveTo(w / 2, 2);
          c.quadraticCurveTo(w * 0.95, h * 0.5, w / 2, h - 2);
          c.quadraticCurveTo(w * 0.05, h * 0.5, w / 2, 2);
          c.fill();
        }),
      32,
      1.8,
    );
    const N = Math.round(36 * s.k);
    const petals: THREE.Group[] = [];
    for (let i = 0; i < N; i++) {
      const g = s.fx.add(new THREE.Group());
      g.position.copy(s.p(-0.92, 0, 0.12));
      s.billboard(g);
      const p = plane(s, g, petal, { w: 0.113 + 0.029 * ((i * 3) % 4) / 3, aspect: 1.72, color: i % 2 ? '#FFEAF4' : '#DC679E' });
      p.mesh.rotation.z = s.rng() * TAU;
      s.tl.to(p.mesh.rotation, { z: `+=${8 + s.rng() * 6}`, duration: 0.8, ease: 'none' }, 0.2);
      petals.push(g);
    }
    // Each petal leaves its own point on the edge before joining the vortex.
    petals.forEach((g, i) => {
      const row = i / N;
      const origin = s.p(-0.92 - row * 0.073, row * 0.91 - 0.45, 0.111);
      const turn = { u: 0 };
      const target = new THREE.Vector3();
      const depth = 0.23 * Math.cos(i * 5.23) - 0.176;
      g.position.copy(origin);
      g.visible = false;
      const t = 0.138 + (1 - row) * 0.087;
      s.tl.set(g, { visible: true }, t);
      s.tl.to(turn, { u: 1, duration: 0.58 - t, ease: 'sine.inOut', onUpdate: () => {
        const a = Math.PI + row * TAU + 4.6 * turn.u;
        const radius = 0.83 + 0.32 * turn.u + 0.19 * Math.cos(3 * a + i);
        const turnIn = Math.min(1, turn.u * 3.37);
        s.p(Math.cos(a) * radius, Math.sin(a) * radius * 0.94, depth, target);
        g.position.lerpVectors(origin, target, turnIn);
      } }, t);
    });
    // beat two: the swarm streams away to the right as one river
    petals.forEach((g, i) => {
      const end = s.p(2.4, 0.2 + (s.rng() - 0.5) * 0.9, -0.1);
      s.tl.to(g.position, { x: end.x, y: end.y, z: end.z, duration: 0.24, ease: 'power2.in' }, 0.58 + (i % 6) * 0.012);
      s.drop(g, 0.86, 0.04);
    });
    s.at(0.2, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.85 }));
    s.at(0.58, () => {
      s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.45 });
      streaks(s, s.p(0.6, 0.2, -0.1), s.right, { count: 12, spread: [0.6, 0.5, 0.1], color: ['#FFD6E6', '#F29BBF'] });
      s.fx.light(s.p(0.6, 0.2, 0.1), { color: '#F29BBF', intensity: 7, duration: 0.35 });
    });
    s.drop(S, 0.4, 0.05);
  },

  // Aki — "Kon!": the fox hand-sign, and the Fox Devil's giant jaws snap shut beside the slab.
  'aki-hayakawa': (s) => {
    const x = s.fit(1.035, 0.874);
    const wrist = stage(s, -x, 0.294, 0.166);
    const fox = hand(s, wrist, '#EBC1A7', '#F6D6C1');
    const cuff = parts(s, fox.root);
    cuff.rod('#F1F1E9', [0, -0.286, 0], [0, -0.167, 0], 0.125, 0.106);
    cuff.rod('#202439', [0, -0.464, -0.015], [0, -0.246, 0], 0.139, 0.13);
    for (let i = 0; i < 3; i++) cuff.ball('*#927C59', [0.054, -0.288 - i * 0.066, 0.118], [0.016, 0.017, 0.01]);
    // The index and little finger are the ears. Bring the two middle
    // fingers to the raised thumb just before the fox opens its eyes.
    const pose = { fold: 0.14, curl: 0.107 };
    const close = () => {
      fox.pose([0.081, pose.curl, pose.curl * 0.942, 0.015], 0.21, pose.fold);
      fox.fingers[2]!.base.rotation.z = 0.077;
    };
    close();
    popIn(s, wrist, 0, 0.136, s.fit(1.926, 1.577), 'power2.out');
    fox.root.rotation.set(0.271, -1.016, 0.582);
    s.tl.to(fox.root.rotation, { z: -0.036, y: 0.379, x: -0.059, duration: 0.23, ease: 'power2.out' }, 0.027);
    s.tl.to(pose, { fold: 0.839, curl: 0.711, duration: 0.115, ease: 'power2.in', onUpdate: close }, 0.043);
    s.tl.to(fox.root.rotation, { y: 1.104, z: -0.206, duration: 0.319, ease: 'sine.inOut' }, 0.296);
    s.drop(wrist, 0.501, 0.196);
    word(s, 'コン!', { t: 0.04, at: s.p(-0.95, 1.15, 0.08), font: 'cjk', weight: 900, fill: '#F2E6D6', stroke: '#E07B2C', w: 0.6, hold: 0.32 });
    s.at(0, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 0.75 }));
    const J = stage(s, x, 0.074, -0.029);
    const mask = pivot(s, J);
    const head = parts(s, mask);
    const coat = '#ECE1D4', edge = '#8B3F29', ink = '#251E2C', scarlet = '#AB342B';
    const skull = pivot(s, mask, 0, 0.09, -0.052);
    const jaw = pivot(s, mask, 0, -0.108, -0.161);
    head.ball(coat, [0, 0.067, -0.024], [0.324, 0.301, 0.257], skull);
    head.ball(ink, [0, -0.015, 0.15], [0.171, 0.134, 0.182], jaw);
    head.ball(coat, [0, -0.019, 0.346], [0.187, 0.061, 0.268], jaw);
    head.ball('#A2434F', [0, 0.036, 0.361], [0.14, 0.052, 0.214], jaw);
    head.ball('#D6BA9E', [0, -0.084, 0.198], [0.194, 0.104, 0.299], skull);
    head.ball(ink, [0, -0.07, 0.471], [0.104, 0.061, 0.063], skull);
    head.rod(scarlet, [0, 0.322, 0.101], [0, 0.171, 0.226], 0.026, 0.002, skull);
    for (const d of [-1, 1]) {
      const side = pivot(s, skull);
      side.scale.x = d;
      const ear = pivot(s, side, 0.214, 0.227, -0.041);
      head.cut(coat, [0.084, 0.12, 0], [[-0.113, 0.027], [0.292, 0.32], [0.179, -0.082]], 0.157, ear);
      head.cut(edge, [0.109, 0.118, 0.079], [[-0.065, 0.017], [0.222, 0.24], [0.153, -0.037]], 0.021, ear);
      ear.rotation.z = -0.479;
      s.tl.to(ear.rotation, { z: 0.198, duration: 0.198, ease: 'back.out(2)' }, 0.137);
      s.tl.to(ear.rotation, { z: -0.351, duration: 0.117, repeat: 1, yoyo: true }, 0.337);
      head.ball(coat, [0.118, -0.091, 0.303], [0.129, 0.102, 0.169], side);
      for (let k = 0; k < 3; k++) {
        const eye = pivot(s, side, 0.132 + 0.064 * k, 0.091 + k * 0.065, 0.198 - k * 0.064, 0.409 + k * 0.142);
        const size = k ? 0.678 : 1;
        head.ball(ink, [0, 0, 0], [0.094, 0.066, 0.064], eye);
        head.ball('+#FF8F27', [0.004, 0, 0.055], [0.048, 0.042, 0.018], eye);
        head.ball(ink, [0.006, -0.003, 0.073], [0.011, 0.039, 0.009], eye).rotation.z = -0.339;
        head.rod(scarlet, [-0.036, 0.092, 0.016], [0.143, 0.053, 0.021], 0.005, 0.017, eye);
        popIn(s, eye, 0.129 + k * 0.035, 0.089, size);
        head.rod(ink, [0.179, -0.063 - k * 0.031, 0.351], [0.468, 0.069 - k * 0.084, 0.31], 0.009, 0.001, side);
        head.rod(coat, [0.213, -0.063 - k * 0.033, 0.038], [0.472, 0.126 - k * 0.163, 0.036], 0.081, 0.003, side);
        head.rod(scarlet, [0.221, -0.072 - k * 0.036, 0.093], [0.403, 0.089 - k * 0.142, 0.062], 0.022, 0.002, side);
      }
      for (let i = 0; i < 4; i++) {
        const u = 0.057 + 0.036 * i;
        const z = 0.427 - i * 0.051;
        head.rod('#FDEFCA', [u, -0.158, z], [u, i === 2 ? -0.319 : -0.232, z + 0.013], 0.032, 0.002, side);
        head.rod('#FFF3D1', [u * d, 0.009, z + 0.066], [u * d, i === 1 ? 0.177 : 0.098, z + 0.109], 0.027, 0.002, jaw);
      }
    }
    jaw.rotation.x = 0.928;
    skull.rotation.x = -0.49;
    mask.rotation.set(0.123, -1.214, 0.262);
    popIn(s, mask, 0.103, 0.177, s.fit(1.292, 0.859), 'power2.out');
    s.tl.to(mask.rotation, { y: -0.593, z: 0.017, duration: 0.249, ease: 'power1.inOut' }, 0.109);
    s.tl.to(skull.rotation, { x: 0.014, duration: 0.113, ease: 'power4.in' }, 0.247);
    s.tl.to(jaw.rotation, { x: 0.092, duration: 0.113, ease: 'power4.in' }, 0.247);
    s.at(0.36, () => {
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 1.35 });
      s.fx.shake(0.14);
      sparks(s, s.p(1.0, 0.05, 0.2), { color: ['#FFE2B8', '#E07B2C'], count: 16, speed: [2, 4.5] });
      s.fx.light(s.p(1.0, 0.05, 0.3), { color: '#E07B2C', intensity: 3.654, duration: 0.267 });
    });
    s.tl.to(jaw.rotation, { x: 0.452, duration: 0.141, ease: 'power2.out' }, 0.391);
    s.tl.to(skull.rotation, { x: -0.169, duration: 0.132, ease: 'sine.out' }, 0.38);
    s.tl.to(mask.rotation, { y: 0.19, z: -0.294, duration: 0.413, ease: 'sine.inOut' }, 0.371);
    s.drop(J, 0.74, 0.2);
  },

  // Vicious — the black cormorant swoops onto the slab's corner and folds its wings; then one cold katana cut and black feathers.
  vicious: (s) => {
    const B = stage(s, 0, 0);
    const bird = new THREE.Group();
    B.add(bird);
    const plume = parts(s, bird);
    plume.ball('#191C2A', [0, 0, 0], [0.122, 0.172, 0.107]).rotation.z = -0.5;
    plume.cut('#121521', [0, 0, 0], [[-0.027, -0.06], [-0.276, -0.28], [-0.129, -0.245], [0.06, -0.082]], 0.022);
    const neck = new THREE.Group();
    bird.add(neck);
    neck.position.set(0.06, 0.063, 0);
    plume.rod('#1E2029', [0, 0, 0], [0.089, 0.142, 0], 0.074, 0.044, neck);
    plume.rod('#1A1D26', [0.089, 0.131, 0], [0.069, 0.249, 0], 0.049, 0.039, neck);
    plume.ball('#171A27', [0.08, 0.248, 0], [0.074, 0.06, 0.063], neck);
    plume.cut('#DBA643', [0.095, 0.231, 0.003], [[0, 0.003], [0.064, 0.022], [0.183, 0.003], [0.17, -0.036], [0.15, -0.019], [0.007, -0.023]], 0.031, neck);
    plume.ball('+#FF3030', [0.109, 0.259, 0.052], [0.013, 0.013, 0.01], neck);
    for (const side of [-1, 1]) {
      plume.rod('#232230', [0, -0.087, side * 0.04], [side * 0.065, -0.219, 0.05], 0.015, 0.01);
      const wing = new THREE.Group();
      bird.add(wing);
      wing.position.set(-0.02, 0.072, side * 0.079);
      plume.cut('#232534', [0, 0, 0], [[0, -0.071], [0, 0.036], [side * 0.301, 0.123], [side * 0.446, 0.017], [side * 0.177, -0.081]], 0.026, wing);
      for (let k = 0; k < 6; k++) {
        const f = k / 5;
        const x = side * (0.138 + 0.172 * f);
        plume.cut(k % 2 ? '#202332' : '#121420', [x, 0.014 + 0.061 * f, k * 0.006], [[-0.042 * side, 0], [0.068 * side, 0.018], [side * (0.12 + 0.153 * f), -0.186 + 0.22 * f], [0.031 * side, -0.095]], 0.018, wing);
      }
      wing.rotation.z = side * 0.96;
      s.tl.to(wing.rotation, { z: side * -0.48, duration: 0.084, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0);
      s.tl.to(wing.rotation, { z: -side * 1.99, y: -0.14, duration: 0.163, ease: 'sine.inOut' }, 0.173);
      s.tl.to(wing.scale, { x: 0.54, y: 0.71, duration: 0.113 }, 0.221);
    }
    neck.rotation.z = -0.9;
    s.tl.to(neck.rotation, { z: 0.19, duration: 0.25, ease: 'sine.inOut' }, 0.07);
    s.tl.to(neck.rotation, { z: -0.27, duration: 0.128, repeat: 1, yoyo: true }, 0.436);
    const perch = s.p(-0.441, 1.03, 0.059);
    const attach = new THREE.Vector3();
    fly(s, B, { from: s.p(-1.78, 1.11, -0.067), to: perch, t: 0, dur: 0.24, arc: 0.149, ease: 'power2.out' });
    // The feet follow the actual upper corner even during the last recoil.
    const follow = s.fx.onUpdate(() => {
      if (!B.parent) { follow(); return; }
      if (s.tl.time() <= 0.24) return;
      const t = Math.min(1, (s.tl.time() - 0.24) / 0.058);
      B.position.lerpVectors(perch, s.onSlab(-0.43, 0.8, 0.059, attach).addScaledVector(s.up, 0.22), t);
    });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.25 }));
    s.drop(B, 0.92, 0.2);
    // the cut
    const S = stage(s, s.fit(0.9, 0.814), -0.45, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.9);
    sword(s, pv, { len: 1.0, w: 0.071, curve: 0.043, tip: 0.1, steel: '#C3C8CF', emissive: '#A8B1CA', glowI: 0.42, guard: 'disc', guardW: 0.11, guardColor: '#2B2B2B', grip: '#141414', gripLen: 0.24 });
    pv.rotation.y = s.fit(0, 0.771);
    popIn(s, S, 0.28, 0.1);
    s.tl.to(pv.rotation, { z: -1.0, duration: 0.1, ease: 'power3.in' }, 0.38);
    s.tl.to(pv.rotation, { z: -0.418, y: 0.267, duration: 0.314, ease: 'power1.inOut' }, 0.502);
    s.at(0.46, () => {
      const at = s.p(0.57, 0.29, -0.185);
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.1 });
      s.fx.slash(at, { angle: -0.9, length: 1.8, width: 0.025, color: '#F2F4F8', duration: 0.3, intensity: 3.4 });
      s.fx.slash(at, { angle: -0.9, length: 1.6, width: 0.05, color: '#8E1A1F', duration: 0.34, intensity: 1.6, delay: 0.02 });
      flakes(s, at, { color: ['#0E0F12', '#2A2C33'], shape: 'feather', count: 14, speed: [0.8, 2], gravity: 1, size: [0.06, 0.1] });
    });
    s.drop(S, 0.82, 0.15);
  },

  // Giyu — Water Breathing: a flowing water dragon coils around the slab in ukiyo-e foam, then 凪 (Dead Calm): perfect still rings.
  'giyu-tomioka': (s) => {
    const st = { u: 0 };
    // Sweep from the left over the crown. The tail catches the crest at the
    // instant of Dead Calm. Both use a time parameter, even on a slow frame.
    const start = Math.PI * 1.1;
    const point = (fraction: number, out: THREE.Vector3) => {
      const t = st.u - fraction * Math.min(st.u, 0.81, (1 - st.u) * 5.2);
      const a = start - t * TAU * 1.15;
      const r = 1.077 + 0.063 * Math.sin(4 * a + t * 9);
      s.p(Math.cos(a) * r, Math.sin(a) * r + 0.05 + t * 0.1, Math.sin(a) * 0.21, out);
    };
    s.tl.to(st, { u: 1, duration: 0.541, ease: 'sine.inOut' }, 0);
    const water = solidMat(s, '#B3DAFF', { metal: 0.08, rough: 0.47, emissive: '#CCEAFF', emissiveIntensity: 0.84 });
    water.map = water.emissiveMap = canvasTex(s, (c, w, h) => {
      c.scale(w / 960, h / 120);
      c.fillStyle = '#143B73';
      c.fillRect(0, 0, 960, 120);
      for (let j = 0; j < 5; j++) {
        c.fillStyle = ['#1D5686', '#378AC5', '#AED3DF', '#32629E', '#497FB5'][j]!;
        c.beginPath();
        c.moveTo(0, 120);
        for (let i = 0; i <= 96; i++) c.lineTo(i * 10, j * 15 + Math.sin(i / 3.2 + j * 0.78) * 9 + 12);
        c.lineTo(960, 120);
        c.fill();
      }
      c.fillStyle = '#F6FFFF';
      for (let i = -1; i < 10; i++) {
        const x = i * 99;
        const height = 68 + 21 * Math.sin(i * 4);
        c.beginPath();
        c.moveTo(x, 120);
        c.bezierCurveTo(x + 24, height + 45, x + 27, height - 23, x + 82, height - 9);
        c.bezierCurveTo(x + 102, height, x + 96, height + 17, x + 79, height + 1);
        c.bezierCurveTo(x + 46, height - 8, x + 45, 114, x + 123, 108);
        c.lineTo(x + 118, 120);
        c.fill();
        for (let k = 0; k < 4; k++) {
          c.beginPath();
          c.arc(x + 58 + k * 11, height - 17 - Math.sin(k) * 5, 2.5 + k * 0.5, 0, TAU);
          c.fill();
        }
      }
    }, 768, 0.125);
    const body = rope(s, { n: 59, width: 0.35, taper: 0.82, mat: water, at: point });
    s.drop(body, 0.468, 0.081);
    const crest = stage(s, 0, 0);
    const head = new THREE.Group();
    crest.add(head);
    const wave = parts(s, head);
    wave.cut('#255491', [0, 0, 0], [[-0.28, 0.04], [-0.074, 0.132], [0.09, 0.109], [0.157, 0.05], [0.228, 0.023], [0.212, -0.053], [0.029, -0.027], [-0.071, -0.083], [-0.239, -0.122]], 0.067);
    wave.cut('#85D5F9', [0, 0, 0.069], [[-0.21, -0.057], [-0.034, -0.059], [0.146, -0.165], [0.053, -0.178], [-0.106, -0.129]], 0.021);
    wave.rod('#FFFAEE', [0.164, -0.019, 0.078], [0.13, -0.089, 0.078], 0.024, 0.003);
    for (let k = 0; k < 4; k++) wave.rod('#C9F0FF', [-0.035 - k * 0.046, 0.096 - k * 0.027, 0.03], [-0.167 - k * 0.061, 0.254 - k * 0.04, 0.021], 0.037, 0.003);
    wave.ball('+#C6FFFF', [0.047, 0.046, 0.073], [0.049, 0.017, 0.015]).rotation.z = -0.32;
    popIn(s, head, 0, 0.107);
    point(0, crest.position);
    const move = s.fx.onUpdate(() => {
      if (!crest.parent) { move(); return; }
      point(0, crest.position);
      head.rotation.z = start - st.u * TAU * 1.15 - Math.PI / 2;
    });
    s.drop(crest, 0.48, 0.076);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      stop = s.fx.trail(crest, { color: '#DDEEFF', width: 0.06, length: 18, intensity: 2 });
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.6 });
    });
    for (const t of [0.12, 0.26, 0.4]) {
      s.at(t, () =>
        burst(s, {
          count: 10,
          at: crest.position.clone(),
          spread: 0.06,
          velocity: { dir: s.up, cone: 1.2, speed: [0.8, 2] },
          life: [0.35, 0.6],
          size: [0.02, 0.045],
          color: ['#E8F4FF', '#8FC1F0'],
          gravity: 4,
          drag: 1,
          shape: 'dot',
          intensity: 1.6,
        }),
      );
    }
    s.at(0.52, () => stop?.(0.15));
    // Dead Calm: everything stops; perfect ripples on the pedestal, the 11th form
    s.at(0.54, () => {
      s.fx.sfx('rarity_rare', { volume: 0.3, rate: 0.7 });
      for (let i = 0; i < 3; i++) s.fx.shockwave(floorPt(s, 0, 0.2, 0.02), { facing: 'y', color: '#9CC8F2', radius: 0.7 + i * 0.35, duration: 0.6, thickness: 0.04, intensity: 1.6, delay: i * 0.08, ease: 'power1.out' });
      s.fx.light(floorPt(s, 0, 0.3, 0.3), { color: '#5C9BE0', intensity: 5, duration: 0.6 });
    });
    word(s, '凪', { t: 0.56, at: s.p(0.98, 0.95, 0.08), font: 'cjk', weight: 900, fill: '#EAF3FF', stroke: '#1C3E6E', halo: '#2E6DB4', w: 0.5, aspect: 1, hold: 0.38 });
  },
  // Archer — Kanshō & Bakuya, black and white, are thrown and cross like a pair of returning birds; then swords rain into the pedestal: Unlimited Blade Works.
  'archer-emiya': (s) => {
    const reach = s.fit(1.452, 1.052);
    for (const d of [-1, 1]) {
      const light = d === 1;
      const origin = s.p(d * reach, 0.508, -0.212);
      const turn = s.p(-d * reach, -0.12, -0.176);
      const back = s.p(d * s.fit(1.124, 0.939), 0.157, 0.142);
      const g = stage(s, 0, 0);
      const pair = pivot(s, g);
      const blade = light ? '*#EEDDC4' : '*#3C3043';
      const engraved = light ? '*#AD804C' : '*#D03C4A';
      const edge = parts(s, pair);
      edge.cut(blade, [0.026, 0.34, 0], [[-0.058, 0], [0.073, 0.014], [0.151, 0.121], [0.159, 0.37], [0.107, 0.537], [-0.093, 0.681], [-0.021, 0.458], [-0.048, 0.174]], 0.047);
      edge.cut('*#DCE0DE', [0.068, 0.385, 0.023], [[0.119, 0.11], [0.162, 0.153], [0.161, 0.368], [0.108, 0.539], [-0.079, 0.659], [0.069, 0.48], [0.105, 0.372]], 0.011);
      for (let j = 0; j < 5; j++) {
        const rune = edge.ring(engraved, [0.032, 0.116 + j * 0.088, 0.026], 0.042, 0.006);
        rune.scale.set(0.671, 1.032, 1);
      }
      edge.cut('*#AC7633', [0, 0.023, 0], [[-0.153, 0.112], [-0.036, 0.021], [0.153, 0.037], [0.109, -0.024], [-0.087, -0.036]], 0.076);
      edge.rod('#442C36', [0, 0.005, 0], [0, -0.242, 0], 0.038, 0.031);
      edge.ring('*#C58C4C', [0, -0.231, 0], 0.041, 0.009);
      for (let i = 0; i < 3; i++) edge.ring(engraved, [0, -0.089 - i * 0.051, 0], 0.038, 0.006).rotation.x = 1.276;
      popIn(s, pair, 0, 0.111, s.fit(1.258, 0.999));
      fly(s, g, { from: origin, to: turn, t: 0, dur: 0.319, arc: 0.813, ease: 'power1.inOut',
        trail: { color: light ? '#E9E4DA' : '#E14833', width: 0.058 } });
      // Both blades reverse sides beneath the platform line, then
      // settle on either shoulder with the engraved flats presented.
      const u = { t: 0 };
      const a = s.p(-d * 0.948, -1.362, -0.269);
      const b = s.p(d * 0.823, -1.213, -0.329);
      s.tl.to(u, { t: 1, duration: 0.378, ease: 'sine.inOut', onUpdate() {
        bez(turn, a, b, back, u.t, g.position);
      } }, 0.319);
      s.tl.to(pair.rotation, { z: d * 6.42, y: 0.814, duration: 0.319, ease: 'none' }, 0);
      s.tl.to(pair.rotation, { z: d * 12.741, y: -0.298, duration: 0.421, ease: 'power1.out' }, 0.319);
      s.at(0.698, () => glint(s, worldOf(pair, 0.056, 0.51, 0.027), { color: light ? '#FFF4DB' : '#FF4D54', size: 0.268 }));
      s.drop(g, 0.881, 0.172);
      const wheel = stage(s, d * s.fit(1.293, 0.974), 0.437, -0.735);
      const teeth = pivot(s, wheel);
      const forge = parts(s, teeth);
      const rim = '*#8F422E';
      forge.ring(rim, [0, 0, 0], 0.487, 0.061);
      forge.ring('*#E88E55', [0, 0, 0.056], 0.498, 0.009);
      forge.ring(rim, [0, 0, 0], 0.239, 0.033);
      for (let i = 0; i < 16; i++) {
        const a = TAU * i / 16;
        forge.box(rim, [0.561 * Math.sin(a), 0.561 * Math.cos(a), 0], [0.117, 0.123, 0.099]).rotation.z = -a;
        if (!(i % 2)) forge.box(rim, [0.331 * Math.sin(a), 0.331 * Math.cos(a), 0], [0.036, 0.223, 0.041]).rotation.z = -a;
      }
      popIn(s, teeth, 0.209, 0.233, s.fit(1.335, 1.087), 'power2.out');
      s.tl.to(teeth.rotation, { z: d * 1.418, y: d * -0.411, duration: 0.734, ease: 'sine.out' }, 0.204);
      s.drop(wheel, 0.743, 0.17);
    }
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.35 }));
    s.at(0.16, () => sparks(s, s.p(0, 0.96, 0.072), { color: ['#FFFFFF', '#B5222B'], count: 12 }));
    // the reality marble: blades drop out of the sky and bite into the pedestal at odd angles
    for (let i = 0; i < 7; i++) {
      const d = i % 2 ? -1 : 1;
      const x = d * (0.569 + Math.floor(i / 2) * s.fit(0.172, 0.115));
      const z = i < 2 ? 0.296 : -0.271 + (i % 3) * 0.073;
      const tilt = d * (0.432 - 0.121 * (i % 4));
      const len = 0.69 + (i % 3) * 0.174;
      const g = s.fx.add(new THREE.Group());
      faceCam(s, g, Math.PI - tilt);
      sword(s, g, { len, w: 0.064 + i % 3 * 0.013, tip: 0.113, steel: '#C9CDD3', emissive: '#F49371', glowI: 0.391,
        guardW: 0.219, guardColor: ['#6B5B3E', '#3A332B', '#8A6A2A'][i % 3], grip: '#2A2224', gripLen: 0.174 });
      const tip = floorPt(s, x, z);
      const rest = tip.clone().addScaledVector(dirOf(s, Math.sin(tilt), Math.cos(tilt)), len * 0.891);
      const t = 0.36 + i * 0.035;
      fly(s, g, { from: rest.clone().addScaledVector(s.up, 1.693), to: rest, t, dur: 0.1, ease: 'power2.in',
        onArrive: () => sparks(s, tip, { color: ['#FFE2B0', '#B5222B'], count: 6, speed: [1, 2.5] }) });
      s.drop(g, 0.824 + 0.012 * i, 0.182);
    }
    s.at(0.46, () => {
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.7 });
      s.fx.shake(0.1);
      embers(s, floorPt(s, 0, 0.3, 0.1), { color: ['#FFB060', '#B5222B'], count: 18, spread: 0.9 });
      s.fx.light(floorPt(s, 0, 0.4, 0.4), { color: '#FF8A4A', intensity: 8, duration: 0.5 });
    });
    word(s, 'I am the bone of my sword.', { t: 0.5, font: 'serif', italic: true, weight: 700, fill: '#E9E4DA', halo: '#B5222B', w: 1.75, aspect: 0.15, hold: 0.4 });
  },

  // Lancer — Gae Bolg: the crimson spear bends its own flight to find the heart, every time. Then the meme: "Hanno ucciso Lancer!"
  'lancer-cu-chulainn': (s) => {
    const x = s.fit(1.034, 0.903);
    const heartAt = s.p(x, 0.073, 0.143);
    const target = stage(s, x, 0.073, 0.143);
    const gem = pivot(s, target);
    const ruby = parts(s, gem);
    const sigil = pivot(s, target, 0, 0, -0.084);
    ruby.ring('*#4B4B64', [0, 0, 0], 0.372, 0.028, sigil);
    ruby.ring('+#BC243E', [0, 0, 0.022], 0.332, 0.006, sigil);
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      ruby.box('*#C39974', [0.382 * Math.cos(a), 0.382 * Math.sin(a), 0.016], [i % 3 === 0 ? 0.123 : 0.051, 0.022, 0.021], sigil).rotation.z = a;
    }
    const lobes = [-1, 1].map(d => {
      const half = pivot(s, gem);
      half.scale.x = d;
      ruby.cut('*#C61536', [0.119, -0.027, 0], [[0, 0.106], [0.082, 0.184], [0.162, 0.179], [0.231, 0.117], [0.239, 0.021],
        [0.174, -0.083], [0, -0.238]], 0.123, half);
      ruby.ball('#DE223E', [0.107, 0.054, 0.043], [0.121, 0.131, 0.053], half);
      ruby.ball('#FFADA4', [0.141, 0.118, 0.086], [0.038, 0.016, 0.012], half).rotation.z = -0.437;
      ruby.rod('*#FA7580', [0.188, 0.019, 0.07], [0.008, -0.209, 0.07], 0.009, 0.003, half);
      return half;
    });
    popIn(s, target, 0, 0.119, s.fit(1.088, 0.932));
    s.tl.to(gem.scale, { x: 1.163, y: 1.163, duration: 0.078, yoyo: true, repeat: 3, ease: 'power2.out' }, 0.053);
    s.tl.to(sigil.rotation, { z: 1.382, duration: 0.38, ease: 'sine.in' }, 0);

    // Gáe Bolg travels tip first. Use the derivative of the same cubic,
    // including the very last frame, so the shaft enters at a known angle.
    const spear = stage(s, 0, 0);
    const lance = pivot(s, spear);
    const iron = parts(s, lance);
    const crimson = '*#BD192F', vermilion = '#ED2539';
    iron.rod(crimson, [0, -1.364, 0], [0, -0.277, 0], 0.03, 0.031);
    iron.rod('+#D02A45', [0.023, -1.329, 0.013], [0.024, -0.354, 0.016], 0.006, 0.006);
    iron.rod(vermilion, [0, -1.284, 0], [0, -1.486, 0], 0.053, 0.006);
    iron.cut(vermilion, [0, -0.197, 0], [[0, 0], [0.074, -0.197], [0.058, -0.272], [0.096, -0.362], [0.021, -0.311], [0, -0.394], [-0.021, -0.311], [-0.096, -0.362], [-0.058, -0.272], [-0.074, -0.197]], 0.037);
    iron.rod('+#FF8F80', [0, -0.323, 0.022], [0, -0.013, 0.024], 0.018, 0.002);
    for (const d of [-1, 1]) {
      iron.rod(crimson, [d * 0.026, -0.225, 0], [d * 0.163, -0.428, 0], 0.035, 0.004);
      iron.rod(crimson, [d * 0.032, -0.322, 0], [d * 0.089, -0.468, 0], 0.021, 0.005);
    }
    for (let k = 0; k < 8; k++) iron.ring(k % 3 ? '*#853348' : '*#E18572', [0, -0.449 - k * 0.103, 0], 0.035, 0.009).rotation.x = 1.283;
    const P: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
      s.p(s.fit(-1.733, -1.213), -0.464, -0.274), s.p(-1.014, 1.926, -0.501), s.p(x + s.fit(0.65, 0.372), 1.977, 0.249), heartAt.clone().addScaledVector(s.toCam, 0.074),
    ];
    const st = { u: 0 };
    const t0 = P[1].clone().sub(P[0]), t1 = P[2].clone().sub(P[1]), t2 = P[3].clone().sub(P[2]);
    const dir = new THREE.Vector3();
    const place = () => {
      const u = st.u, v = 1 - u;
      bez(P[0], P[1], P[2], P[3], u, spear.position);
      dir.copy(t0).multiplyScalar(v * v).addScaledVector(t1, 2 * u * v).addScaledVector(t2, u * u).normalize();
      spear.quaternion.copy(s.fx.camera.quaternion);
      spear.rotateZ(Math.atan2(-dir.dot(s.right), dir.dot(s.up)));
      spear.rotateX(Math.asin(THREE.MathUtils.clamp(dir.dot(s.toCam), -1, 1)));
    };
    lance.scale.setScalar(s.fit(1, 0.851));
    place();
    s.tl.to(st, { u: 1, duration: 0.34, ease: 'power1.in', onUpdate: place }, 0.04);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.04, () => {
      stop = s.fx.trail(spear, { color: '#FF3B3B', width: 0.05, length: 16, intensity: 2.2 });
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 1.4 });
    });
    s.at(0.38, () => {
      stop?.(0.2);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.2 });
      s.fx.hitStop(0.04, 0.06);
      s.fx.shake(0.12);
      burst(s, { count: 14, at: heartAt, spread: 0.05, velocity: { dir: s.right, cone: 1.2, speed: [1, 2.6] }, life: [0.4, 0.7], size: [0.03, 0.06], color: ['#B3121F', '#6A0A0E'], gravity: 5, drag: 1, shape: 'dot', blend: 'alpha', intensity: 1 });
      sparks(s, heartAt, { color: ['#FFFFFF', '#FF3B3B'], count: 14 });
      s.fx.light(heartAt, { color: '#FF2A2A', intensity: 10, duration: 0.35 });
    });
    s.tl.to(lance.position, { y: 0.247, duration: 0.082, ease: 'power3.out' }, 0.379);
    s.tl.to(lance.rotation, { z: -0.243, duration: 0.354, ease: 'elastic.out(1,0.395)' }, 0.38);
    for (let j = 0; j < 2; j++) {
      const side = lobes[j]!, sign = j ? 1 : -1;
      s.tl.to(side.position, { x: sign * 0.148, y: -0.213, duration: 0.317, ease: 'power1.in' }, 0.38);
      s.tl.to(side.rotation, { z: sign * -0.864, y: sign * 0.682, duration: 0.321, ease: 'power2.out' }, 0.381);
    }
    s.tl.to(sigil.rotation, { x: 1.649, duration: 0.432, ease: 'power1.in' }, 0.408);
    s.tl.to(sigil.position, { y: -0.507, duration: 0.432, ease: 'power2.in' }, 0.408);
    s.drop(target, 0.659, 0.164);
    s.drop(spear, 0.747, 0.168);
    word(s, 'Hanno ucciso Lancer!', { t: 0.56, at: s.p(-0.1, 1.15, 0.06), font: 'display', weight: 800, italic: true, fill: '#F2EDE4', stroke: '#2B4BB8', w: 1.75, aspect: 0.18, hold: 0.4 });
  },

  // Takasugi — the kiseru breathes a slow violet plume and golden butterflies (his kimono) drift out of it; then one cold cut.
  'takasugi-shinsuke': (s) => {
    // The pivot sits in the tiny bowl so both the heat and the butterflies
    // leave the same point even when the bamboo stem is tipped.
    const K = stage(s, -0.65, 0.64, 0.14);
    const pipe = parts(s, K);
    pipe.rod('#401E23', [-0.69, -0.09, 0], [-0.11, -0.09, 0], 0.023);
    pipe.rod('*#B47732', [-0.87, -0.09, 0], [-0.64, -0.09, 0], 0.014, 0.037);
    pipe.rod('*#EBAC53', [-0.17, -0.09, 0], [-0.038, -0.09, 0], 0.037, 0.025);
    for (const x of [-0.66, -0.61, -0.2, -0.15]) pipe.ring('*#FFE590', [x, -0.09, 0], 0.031, 0.008).rotation.y = Math.PI / 2;
    pipe.rod('*#DB9C4B', [-0.043, -0.091, 0], [0, -0.054, 0], 0.025);
    pipe.rod('*#F5BB69', [0, -0.065, 0], [0, 0, 0], 0.029, 0.065);
    pipe.ring('*#FFE597', [0, 0, 0], 0.059, 0.01).rotation.x = Math.PI / 2;
    const ember = pipe.ball('+#FF4B17', [0, 0, 0], [0.048, 0.023, 0.048]);
    const bowl = K.position.clone();
    popIn(s, K, 0, 0.14);
    s.tl.fromTo(K.rotation, { z: 0.8 }, { z: -0.14, duration: 0.42, ease: 'power3.out' }, 0);
    s.tl.to(ember.scale, { y: 0.044, x: 0.059, duration: 0.09, yoyo: true, repeat: 5 }, 0.12);
    for (const t of [0.08, 0.25, 0.42]) s.at(t, () => smoke(s, bowl, { count: 5, color: ['#C29AE8', '#5B2A86'], size: [0.09, 0.18], rise: [0.38, 0.76], opacity: [0.33, 0.49] }));
    s.at(0.05, () => s.fx.light(bowl, { color: '#FF8A3A', intensity: 3, duration: 0.6 }));
    s.drop(K, 0.8, 0.18);
    // Each pair of wings closes along the body on a slightly different beat.
    const flock = stage(s, 0, 0);
    const wing = parts(s, flock);
    for (let i = 0; i < 5; i++) {
      const b = pivot(s, flock, -0.65, 0.64, 0.14);
      const t = 0.1 + i * 0.057;
      const span = 0.49 + 0.034 * i;
      const turn = 0.27 - i * 0.24;
      wing.ball('#35153C', [0, 0, 0], [0.012, 0.069, 0.014], b);
      for (const e of [-1, 1]) {
        const hinge = pivot(s, b);
        hinge.scale.x = e;
        wing.cut('#FFCC4D', [0.068, 0.053, 0], [[0, 0], [0.045, 0.092], [0.13, 0.116], [0.126, 0.054], [0.079, 0.015], [0.008, -0.01]], 0.007, hinge);
        wing.ball('*#DB7923', [0.046, -0.035, 0], [0.044, 0.059, 0.009], hinge).rotation.z = 0.48;
        wing.ball('#693564', [0.091, 0.075, 0.012], [0.017, 0.023, 0.006], hinge);
        s.tl.fromTo(hinge.rotation, { y: -e * 1.24 }, { y: e * 0.53, duration: span / 8, yoyo: true, repeat: 7, ease: 'sine.inOut' }, t);
      }
      popIn(s, b, t, 0.13, 0.79 + 0.14 * (i % 3));
      s.tl.to(b.position, { x: -1.13 + i * 0.59, z: 0.23 + 0.09 * (i % 2), duration: span, ease: 'sine.inOut' }, t);
      s.tl.to(b.position, { y: 1.06 + (i % 2) * 0.25, duration: span, ease: 'power2.out' }, t);
      s.tl.to(b.rotation, { z: turn, duration: span, ease: 'sine.out' }, t);
    }
    s.drop(flock, 0.94, 0.16);
    s.at(0.1, () => s.fx.sfx('mythic_wings', { volume: 0.25, rate: 1.6 }));
    // the cut
    s.at(0.5, () => {
      const at = s.p(0.78, -0.2, -0.18);
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.2 });
      s.fx.slash(at, { angle: 0.75, length: 1.6, width: 0.03, color: '#D9C8FF', duration: 0.3, intensity: 3.4, curve: 0.08 });
      sparks(s, at, { color: ['#FFFFFF', '#E0B44A'], count: 12 });
      s.fx.light(at, { color: '#5B2A86', intensity: 8, duration: 0.3 });
    });
  },

  // Goemon — three invisible cuts, a click of the scabbard, and a steel plate falls apart; then the konnyaku: the blade bounces off. "?!"
  goemon: (s) => {
    const P = stage(s, 1.0, 0.25, 0.18);
    // A third cut through the diagonal bisects the two opposite quadrants.
    const plate = parts(s, P);
    const pieces: THREE.Group[] = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const outlines: [number, number][][] = x === y
        ? [[[0, 0], [0.27, 0], [0.27, 0.27]], [[0, 0], [0, 0.27], [0.27, 0.27]]]
        : [[[0, 0], [0.27, 0], [0.27, 0.27], [0, 0.27]]];
      outlines.forEach((face, i) => {
        const piece = pivot(s, P, x * 0.14, y * 0.14);
        plate.cut('*#99ADBD', [0, 0, 0], face.map(([u, v]) => [x * u, y * v]), 0.065, piece);
        const bx = x * (i ? -0.018 : 0.075), by = y * (outlines.length > 1 && !i ? -0.018 : 0.075);
        plate.ball('*#EDF6FF', [bx, by, 0.037], [0.034, 0.034, 0.02], piece);
        plate.box('#3E4951', [bx, by, 0.057], [0.043, 0.009, 0.004], piece).rotation.z = x * y * 0.64;
        pieces.push(piece);
      });
    }
    dropIn(s, P, 0, 1.3, 0, 0.14, 'power2.in');
    const cuts = [
      { t: 0.14, a: 0 },
      { t: 0.18, a: Math.PI / 2 },
      { t: 0.22, a: 0.78 },
    ];
    for (const d of cuts) s.at(d.t, () => s.fx.slash(s.p(1.0, 0.25, 0.26), { angle: d.a, length: 0.75, width: 0.014, color: '#FFFFFF', duration: 0.16, intensity: 4.5 }));
    s.at(0.14, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.7 }));
    // ...click. Then it falls apart.
    s.at(0.36, () => {
      s.fx.sfx('ui_click', { volume: 0.5, rate: 0.8 });
      glint(s, s.p(0.62, -0.75, 0.25), { size: 0.24 });
    });
    pieces.forEach((m, i) => {
      const { x, y } = m.position;
      const left = i === 1 || i === 5;
      const t = 0.36 + i * 0.009;
      s.tl.to(m.position, { x: x * (left ? 1.24 : 3.14), z: (i % 3) * 0.085, duration: 0.36, ease: 'power1.out' }, t);
      s.tl.to(m.position, { y: y * (left ? 2 : 1.3) - 0.95, duration: 0.39, ease: 'power2.in' }, t);
      s.tl.to(m.rotation, { z: (left ? -11 : 9) * x, x: y * (5 + i), duration: 0.39, ease: 'power1.in' }, t);
    });
    s.drop(P, 0.8, 0.1);
    // the konnyaku: the one thing Zantetsuken can't cut
    const KJ = card(
      s,
      s.p(-1.0, 0.25, 0.15),
      (c, w, h) => {
        rrect(c, w * 0.08, h * 0.12, w * 0.84, h * 0.76, w * 0.1);
        c.fillStyle = '#7C7A78';
        c.fill();
        c.strokeStyle = '#3E3C3A';
        c.lineWidth = 5;
        c.stroke();
        c.fillStyle = '#4A4846';
        for (let i = 0; i < 26; i++) {
          c.beginPath();
          c.arc(w * (0.15 + s.rng() * 0.7), h * (0.2 + s.rng() * 0.6), w * 0.015, 0, TAU);
          c.fill();
        }
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.fillRect(w * 0.16, h * 0.18, w * 0.3, h * 0.06);
      },
      { w: 0.62, aspect: 0.78, blend: 'alpha', opacity: 0 },
    );
    s.tl.set(KJ.mat, { opacity: 1 }, 0.42);
    dropIn(s, KJ.g, 0, 1.2, 0.42, 0.12, 'power2.in');
    s.at(0.6, () => {
      const at = s.p(-1.0, 0.25, 0.3);
      s.fx.slash(at, { angle: -0.5, length: 0.74, width: 0.02, color: '#FFFFFF', duration: 0.12, intensity: 4 });
      sparks(s, at, { color: ['#FFFFFF', '#C9CCD1'], count: 10, dir: dirOf(s, 1, 0.6), cone: 0.6, speed: [2, 4] });
    });
    s.tl.to(KJ.mesh.scale, { x: 1.28, y: 0.63, duration: 0.046, ease: 'power2.out' }, 0.6);
    s.tl.to(KJ.mesh.scale, { x: 1, y: 1, duration: 0.32, ease: 'elastic.out(1.3,0.31)' }, 0.646);
    word(s, '?!', { t: 0.64, at: s.p(-1.0, 0.72, 0.15), font: 'display', weight: 900, fill: '#F2EEE4', stroke: '#5B4B8A', w: 0.4, aspect: 0.6, hold: 0.3 });
    s.drop(KJ.g, 1.0, 0.2);
  },

  // Law — "ROOM": the blue operating sphere swells over the slab, Kikoku carves the space; "SHAMBLES": a heart sits in a glass cube.
  'trafalgar-law': (s) => {
    s.at(0, () => {
      s.fx.sfx('mythic_portal', { volume: 0.35, rate: 1.4 });
      s.fx.sphere(s.center, { mode: 'shell', color: '#4FA3E0', radius: 1.45, duration: 0.95, grow: 0.22, intensity: 1.4 });
      s.fx.shockwave(floorPt(s, 0, 0, 0.02), { facing: 'y', color: '#7FC4F0', radius: 1.4, duration: 0.4, thickness: 0.04, intensity: 1.8 });
    });
    word(s, 'ROOM', { t: 0.02, at: s.p(s.fit(0, 0.272), s.fit(1.15, 1.316), 0.05), font: 'mono', weight: 800, fill: '#DDF0FF', stroke: '#1C3E6E', w: 0.8, hold: 0.162 });
    // Kikoku: the long nodachi and two cuts across the room
    const S = stage(s, 1.01, -0.5, -0.15);
    const pv = pivot(s, S, 0, 0, 0, 0.2);
    sword(s, pv, { len: 1.52, w: 0.085, curve: 0.04, tip: 0.13, emissive: '#BDD5E3', glowI: 0.48, guard: 'disc', guardW: 0.23, guardColor: '#E8E0D0', grip: '#1C1C1F', gripR: 0.048, gripLen: 0.38 });
    const hilt = parts(s, pv);
    for (let i = 0; i < 6; i++) hilt.box('#FBD153', [0, -0.077 - i * 0.056, 0.047], [0.033, 0.033, 0.009]).rotation.z = 0.78;
    for (let i = -2; i < 3; i++) hilt.ball('#F6F1DD', [i * 0.049, 0, 0.04], [0.036, i % 2 ? 0.035 : 0.046, 0.052]);
    hilt.rod('*#E8B739', [0, -0.39, 0], [0, -0.43, 0], 0.064, 0.052);
    popIn(s, S, 0.08, 0.1);
    s.tl.to(pv.rotation, { z: 1.2, duration: 0.12, ease: 'power3.in' }, 0.2);
    for (const [t, a] of [[0.26, -0.15], [0.32, 1.45]] as const) s.at(t, () => s.fx.slash(s.p(0, 0.1, -0.24), { angle: a, length: 2.4, width: 0.02, color: '#BFE6FF', duration: 0.28, intensity: 3.2 }));
    s.drop(S, 0.6, 0.12);
    // The stone and the captured heart trade positions inside ROOM.
    // Two arcs at opposing depths keep the face clear during the switch.
    const x = s.fit(1.047, 0.891);
    const C = stage(s, -x, 0.404, 0.142);
    const side = pivot(s, C);
    const cube = prop(s, new THREE.BoxGeometry(0.536, 0.536, 0.536), glowMat(s, '#9FD8FF', { intensity: 1.074, opacity: 0.342, fresnel: true }).material, [0, 0, 0], side);
    const facets = parts(s, cube);
    for (const x of [-0.268, 0.268]) for (const y of [-0.268, 0.268]) {
      facets.box('#ABE2FF', [x, y, 0], [0.011, 0.011, 0.536]);
      facets.box('#ABE2FF', [0, x, y], [0.536, 0.011, 0.011]);
      facets.box('#ABE2FF', [x, 0, y], [0.011, 0.536, 0.011]);
    }
    popIn(s, side, 0.079, 0.163, s.fit(1.24, 1.081));
    s.tl.to(cube.rotation, { y: 1.875, x: 0.373, duration: 0.731, ease: 'power1.inOut' }, 0.164);
    const exchange = stage(s, 0, 0, 0);
    const heart = pivot(s, exchange, x, 0.214, -0.212);
    const pebble = pivot(s, exchange, -x, 0.404, 0.142);
    const body = parts(s, heart);
    const ruby = '*#C2173A', light = '#DE4661', blue = '*#5C67AD';
    body.ball(ruby, [-0.017, 0.009, -0.018], [0.128, 0.15, 0.117]);
    body.ball(light, [0.044, -0.026, 0.037], [0.097, 0.153, 0.092]).rotation.z = 0.372;
    body.ball('#872337', [-0.078, -0.043, 0.048], [0.079, 0.114, 0.069]).rotation.z = 0.566;
    body.part(new THREE.TorusGeometry(0.068, 0.026, 7, 23, Math.PI), '#B02B40', [-0.007, 0.117, 0.017]);
    body.rod(blue, [-0.083, 0.016, 0.071], [0.023, 0.138, 0.122], 0.02, 0.023);
    body.rod(blue, [0.022, 0.138, 0.122], [0.119, 0.141, 0.137], 0.023, 0.017);
    for (let j = 0; j < 3; j++) body.rod(light, [j * 0.033 - 0.049, 0.161, 0.018], [j * 0.039 - 0.049, 0.203, 0.022], 0.015, 0.012);
    const basalt = body.part(new THREE.DodecahedronGeometry(0.176), '#596687', [0, 0, 0], pebble);
    basalt.scale.y = 0.731;
    body.part(new THREE.IcosahedronGeometry(0.088), '#939EB7', [0.07, 0.074, 0.034], pebble);
    const size = s.fit(1.237, 1.069);
    popIn(s, pebble, 0.079, 0.165, size);
    popIn(s, heart, 0.202, 0.174, size);
    s.tl.to(heart.rotation, { y: 0.508, z: 0.247, duration: 0.348, ease: 'power2.out' }, 0.217);
    s.tl.to(pebble.rotation, { y: 3.327, x: -0.87, duration: 0.511, ease: 'sine.inOut' }, 0.313);
    const travel = { u: 0 };
    s.tl.to(travel, { u: 1, duration: 0.194, ease: 'power2.inOut', onUpdate() {
      const t = travel.u, bend = Math.sin(t * Math.PI);
      heart.position.set(x * (1 - 2 * t), 0.214 + 0.19 * t + 0.772 * bend, -0.212 + 0.354 * t - 0.471 * bend);
      pebble.position.set(x * (2 * t - 1), 0.404 - 0.586 * t - 0.85 * bend, 0.142 - 0.258 * bend);
    } }, 0.323);
    s.tl.to(heart.rotation, { y: -0.512, z: -0.173, duration: 0.281, ease: 'sine.inOut' }, 0.572);
    s.tl.to(heart.scale, { x: 1.171 * size, y: 1.171 * size, z: 1.171 * size, duration: 0.083, yoyo: true, repeat: 3 }, 0.522);
    s.at(0.517, () => {
      for (const item of [pebble, heart]) glint(s, worldOf(item, 0, 0, 0.124), { color: '#A7E0FF', size: 0.39 });
    });
    s.tl.to(pebble.position, { y: -0.84, duration: 0.287, ease: 'bounce.out' }, 0.549);
    s.drop(exchange, 0.868, 0.163);
    s.at(0.42, () => {
      s.fx.sfx('ui_swap', { volume: 0.4, rate: 1.2 });
      s.fx.light(s.p(-1.0, 0.55, 0.3), { color: '#4FA3E0', intensity: 6, duration: 0.4 });
    });
    word(s, 'SHAMBLES', { t: 0.44, at: s.p(-1.0, 1.06, 0.12), font: 'mono', weight: 800, fill: '#F2C230', stroke: '#1C2A44', w: 0.96, hold: 0.36 });
    s.drop(C, 0.865, 0.186);
  },

  // Cha Hae-In — her sword dance spins golden ribbons around the slab; then the mana-smell gag: a soft scent curl and a blushing heart.
  'cha-hae-in': (s) => {
    const paths: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
      [s.p(-1.3, -0.6, 0.2), s.p(-1.4, 1.2, 0.3), s.p(1.4, 1.2, 0.3), s.p(1.2, -0.2, 0.25)],
      [s.p(1.3, 0.7, 0.2), s.p(1.5, -1.0, 0.3), s.p(-1.5, -1.0, 0.3), s.p(-1.2, 0.3, 0.25)],
      [s.p(-1.1, 0.2, -0.19), s.p(-0.2, 1.5, -0.53), s.p(0.4, -1.3, -0.4), s.p(s.fit(1.134, 0.894), 0.9, -0.079)],
    ];
    const tips = paths.map((p, i) => whip(s, p, { t: i * 0.1, dur: 0.24, ease: 'sine.inOut', color: i % 2 ? '#C9D6EA' : '#F2D27A', width: 0.05, length: 16 }));
    const last = s.fx.add(tips[2]);
    faceCam(s, last);
    const dancer = pivot(s, last, 0, 0, 0, 1.14);
    const guard = pivot(s, dancer, 0, -1.03, 0);
    sword(s, guard, { len: 1.03, w: 0.098, tip: 0.18, guardW: 0.27, guardColor: '#EAAB42', grip: '#452C42', steel: '#FFE495', emissive: '#F6CB6C', glowI: 0.74 });
    const jewel = parts(s, guard);
    jewel.box('*#E49831', [0, 0, 0.02], [0.115, 0.115, 0.052]).rotation.z = Math.PI / 4;
    jewel.ball('#AA1534', [0, 0, 0.046], [0.046, 0.056, 0.03]);
    for (const e of [-1, 1]) jewel.rod('*#FFDF8D', [e * 0.052, 0, 0], [e * 0.19, 0.094, 0], 0.029, 0.004);
    for (let j = 0; j < 5; j++) jewel.ring(j % 2 ? '*#BB813C' : '#682844', [0, -0.058 - j * 0.039, 0], 0.034, 0.007).rotation.x = 1.37;
    // A silk sash trails the moving hilt. Sample successive points on
    // the same third arc, then settle the free end under gravity.
    const ribbon = strand(s, guard, solidMat(s, '#B33352', { metal: 0.163, rough: 0.347, emissive: '#C73757', emissiveIntensity: 0.658 }), 25);
    const gold = strand(s, guard, glowMat(s, '#FFAF53', { intensity: 1.488 }).material, 25);
    const swing = { t: 0 };
    const anchor = new THREE.Vector3(0, -0.232, 0);
    const wake = () => {
      const t = swing.t;
      const settled = Math.min(1, Math.max(0, (t - 0.231) / 0.201));
      for (let j = 0; j <= 25; j++) {
        const f = j / 25;
        const phase = 7.3 * f - 14 * t;
        const u = Math.min(1, Math.max(0, (t - f * 0.128) / 0.24));
        const trail = ribbon.pts[j]!;
        bez(...paths[2]!, 0.5 - Math.cos(u * Math.PI) * 0.5, trail);
        guard.worldToLocal(trail);
        trail.lerp(anchor, 1 - f * 0.352 * (1 - settled));
        trail.x += f * (0.127 * Math.sin(phase) - 0.351 * settled);
        trail.y -= f * (0.315 + 0.11 * Math.cos(phase));
        trail.z += f * Math.sin(4.2 * f + t * 11) * 0.162;
        gold.pts[j]!.copy(trail).addScaledVector(Y_AXIS, 0.02);
      }
      ribbon.bend(0.026);
      gold.bend(0.006);
    };
    s.tl.to(swing, { t: 0.624, duration: 0.624, ease: 'none', onUpdate: wake }, 0.2);
    popIn(s, dancer, 0.199, 0.127, s.fit(1.111, 1.038));
    s.tl.to(dancer.rotation, { z: -0.143, duration: 0.31, ease: 'sine.inOut' }, 0.2);
    s.tl.to(dancer.rotation, { z: 0.079, duration: 0.32, ease: 'power1.inOut' }, 0.51);
    s.drop(last, 0.68, 0.18);
    for (const t of [0.1, 0.32]) s.at(t, () => sparks(s, s.p(t < 0.2 ? -0.89 : 0.82, 0.48, 0.16), { color: ['#FFF6D8', '#F2D27A'], count: 8, speed: [1.5, 3] }));
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.38, rate: 1.3 }));
    // A folded lavender handkerchief snaps open on the opposite side.
    const haze = stage(s, s.fit(-1.107, -0.904), 0.084, 0.204);
    const folds = parts(s, haze);
    const cloth = '#E9DDF0', lace = '*#E9B654';
    const pleat = pivot(s, haze, 0, 0, 0, -0.292);
    folds.cut(cloth, [0, -0.078, 0], [[-0.321, 0.118], [0, 0.212], [0.319, 0.11], [0.012, -0.371]], 0.034, pleat);
    for (const d of [-1, 1]) {
      const wing = pivot(s, pleat, 0, 0.151, 0.024);
      wing.scale.x = d;
      folds.cut('#F8F1F1', [0.143, -0.153, 0], [[0, 0], [0.278, 0.075], [0.317, -0.061], [0.137, -0.389]], 0.026, wing);
      folds.rod(lace, [0.299, -0.038, 0.021], [0.137, -0.364, 0.021], 0.012, 0.006, wing);
      wing.rotation.y = -d * 1.462;
      s.tl.to(wing.rotation, { y: d * 0.241, duration: 0.152, ease: 'back.out(1.726)' }, 0.478);
      for (let i = 0; i < 3; i++) folds.ball('#BB4569', [d * (0.046 + i * 0.016), -0.014 + i * 0.049, 0.035], [0.028, 0.043, 0.009], pleat).rotation.z = d * 0.669;
    }
    folds.ball(lace, [0, 0, 0.049], [0.049, 0.051, 0.036], pleat);
    popIn(s, haze, 0.376, 0.187, s.fit(1.117, 0.887));
    s.tl.to(pleat.rotation, { z: 0.296, y: 0.211, duration: 0.276, ease: 'sine.inOut' }, 0.364);
    s.tl.to(pleat.rotation, { z: -0.136, duration: 0.217, ease: 'sine.out' }, 0.659);
    s.drop(haze, 0.859, 0.163);
    // Upward scent curls.
    emblem(
      s,
      (c, w, h) => {
        c.strokeStyle = '#E8DFF5';
        c.lineWidth = w * 0.04;
        for (const x of [0.3, 0.5, 0.7]) {
          c.beginPath();
          for (let i = 0; i <= 20; i++) {
            const u = i / 20;
            const px = w * x + Math.sin(u * 9 + x * 4) * w * 0.05;
            const py = h * (0.95 - u * 0.85);
            if (i) c.lineTo(px, py);
            else c.moveTo(px, py);
          }
          c.stroke();
        }
      },
      { t: 0.4, w: 0.42, aspect: 1.1, at: s.p(-0.944, 0.608, 0.12), blend: 'alpha', opacity: 0.75, hold: 0.3, drift: 1.1 },
    );
    emblem(
      s,
      (c, w, h) =>
        glow(c, '#FF8FB0', 10, () => {
          c.fillStyle = '#FF7FA6';
          c.beginPath();
          c.moveTo(w / 2, h * 0.86);
          c.bezierCurveTo(w * 0.06, h * 0.52, w * 0.14, h * 0.12, w / 2, h * 0.32);
          c.bezierCurveTo(w * 0.86, h * 0.12, w * 0.94, h * 0.52, w / 2, h * 0.86);
          c.fill();
        }),
      { t: 0.56, w: 0.57, at: s.p(-0.881, 1.067, 0.14), blend: 'alpha', hold: 0.3 },
    );
    s.at(0.56, () => s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.6 }));
  },

  // Yor — the Thorn Princess's golden stilettos thud into the pedestal amid rose petals; then her cooking: a purple blob that fumes a skull.
  'yor-forger': (s) => {
    const goldM = solidMat(s, '#D9B45A', { metal: 0.95, rough: 0.25 });
    const steelM = solidMat(s, '#F9C854', { metal: 0.9, rough: 0.22, emissive: '#FFD65D', emissiveIntensity: 0.58 });
    [-1, 1].forEach((e, i) => {
      const g = s.fx.add(new THREE.Group());
      const pv = pivot(s, g, 0, 0, 0);
      extrude(s, pv, bladePts(0.72, 0.065, 0, 0.27, 0.55), steelM, 0.012, 0.002);
      prop(s, new THREE.CylinderGeometry(0.038, 0.032, 0.21, 12), goldM, [0, -0.11, 0], pv);
      prop(s, new THREE.TorusGeometry(0.077, 0.02, 8, 24), steelM, [0, -0.27, 0], pv);
      const rose = parts(s, pv);
      rose.ring('*#FFE893', [0, -0.02, 0], 0.041, 0.015).rotation.x = Math.PI / 2;
      rose.ball('#AA0824', [0, -0.074, 0.026], [0.022, 0.034, 0.026]);
      const tilt = e * 0.25;
      faceCam(s, g, Math.PI + tilt);
      const tip = floorPt(s, e * 0.91, 0.34);
      const rest = tip.clone().addScaledVector(dirOf(s, -Math.sin(tilt), Math.cos(tilt)), 0.708);
      fly(s, g, {
        from: s.p(-e * 0.4, 1.4, 0.3),
        to: rest,
        t: i * 0.06,
        dur: 0.16,
        ease: 'power2.in',
        trail: { color: '#D9B45A', width: 0.03 },
        onArrive: () => {
          sparks(s, tip, { color: ['#FFF4E0', '#D9B45A'], count: 8, speed: [1, 2.5] });
          flakes(s, tip.clone().addScaledVector(s.up, 0.15), { color: ['#B3123A', '#7A0A24', '#E04A6A'], shape: 'feather', count: 10, speed: [0.5, 1.4], gravity: 0.6, size: [0.05, 0.08] });
        },
      });
      s.tl.to(g.rotation, { z: '+=0.08', duration: 0.04, yoyo: true, repeat: 3 }, 0.18 + i * 0.06);
      s.drop(g, 0.62, 0.15);
    });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.5 }));
    // dinner is served
    const D = card(
      s,
      s.p(1.0, 0.3, 0.14),
      (c, w, h) => {
        c.fillStyle = '#F2EEE6';
        c.beginPath();
        c.ellipse(w / 2, h * 0.78, w * 0.46, h * 0.14, 0, 0, TAU);
        c.fill();
        c.strokeStyle = '#B3123A';
        c.lineWidth = 3;
        c.stroke();
        c.fillStyle = '#3A1A4A';
        c.beginPath();
        c.moveTo(w * 0.2, h * 0.76);
        c.bezierCurveTo(w * 0.18, h * 0.4, w * 0.4, h * 0.36, w * 0.5, h * 0.48);
        c.bezierCurveTo(w * 0.62, h * 0.3, w * 0.84, h * 0.44, w * 0.8, h * 0.76);
        c.closePath();
        c.fill();
        c.fillStyle = '#7A3AA0';
        for (const [x, y, r] of [[0.36, 0.56, 0.05], [0.6, 0.5, 0.04], [0.68, 0.64, 0.03]] as const) {
          c.beginPath();
          c.arc(w * x, h * y, w * r, 0, TAU);
          c.fill();
        }
      },
      { w: 0.71, aspect: 0.8, blend: 'alpha', opacity: 0 },
    );
    s.tl.set(D.mat, { opacity: 1 }, 0.4);
    popIn(s, D.g, 0.4, 0.14);
    s.at(0.44, () => {
      s.fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.6 });
      smoke(s, s.p(1.0, 0.42, 0.14), { count: 6, color: ['#6A2A8A', '#3A1A4A'], size: [0.1, 0.18], rise: [0.3, 0.7], opacity: [0.3, 0.45] });
    });
    emblem(
      s,
      (c, w, h) => {
        c.fillStyle = '#B98AD6';
        c.beginPath();
        c.ellipse(w / 2, h * 0.42, w * 0.36, h * 0.34, 0, 0, TAU);
        c.fill();
        c.fillRect(w * 0.3, h * 0.6, w * 0.4, h * 0.25);
        c.fillStyle = '#2A0E36';
        for (const e of [-1, 1]) {
          c.beginPath();
          c.ellipse(w / 2 + e * w * 0.14, h * 0.42, w * 0.09, h * 0.1, 0, 0, TAU);
          c.fill();
        }
        poly(c, [[w * 0.5, h * 0.55], [w * 0.45, h * 0.64], [w * 0.55, h * 0.64]], { fill: '#2A0E36' });
        for (let i = 0; i < 4; i++) c.fillRect(w * (0.33 + i * 0.09), h * 0.75, w * 0.04, h * 0.1);
      },
      { t: 0.5, w: 0.4, at: s.p(1.02, 0.82, 0.12), blend: 'alpha', opacity: 0.85, hold: 0.3, drift: 1.25 },
    );
    s.drop(D.g, 0.98, 0.2);
  },

  // Kojiro — the Monohoshizao, a blade longer than a man, sweeps one enormous silent arc through falling ginkgo leaves; no sound reaches him: "……"
  'sasaki-kojiro': (s) => {
    const G = stage(s, 0.15, -0.75, -0.2);
    const pv = pivot(s, G, 0, 0, 0, 1.25);
    sword(s, pv, { len: 1.75, w: 0.06, curve: 0.05, tip: 0.12, steel: '#D8DEE6', guard: 'disc', guardW: 0.12, guardColor: '#3A5F7D', grip: '#E8E2D0', gripLen: 0.3 });
    popIn(s, G, 0, 0.12);
    s.at(0, () => flakes(s, s.p(0, 1.4, -0.1), { color: ['#E8C24A', '#F2D27A', '#C99A2A'], shape: 'feather', count: 22, spread: [1.4, 0.2, 0.3], speed: [0.1, 0.4], gravity: 0.9, dir: [0, -1, 0], life: [1, 1.4], size: [0.06, 0.1] }));
    // Sample the eased katana arc at four instants. A leaf arrives whole
    // at each contact and only then do its two lobes tumble independently.
    const canopy = stage(s, 0, 0, -0.16);
    const fan = parts(s, canopy);
    for (const [i, t] of [0.222, 0.257, 0.318, 0.347].entries()) {
      const u = (t - 0.14) / 0.3;
      const a = 1.25 - 2.5 * (u < 0.5 ? 4 * u ** 3 : 1 - 4 * (1 - u) ** 3);
      const len = i === 3 ? 1.34 : 1.64;
      const x = 0.15 - Math.sin(a) * len, y = -0.75 + Math.cos(a) * len;
      const leaf = pivot(s, canopy, x, y, 0, a);
      s.tl.from(leaf.position, { x: x + 0.28, y: y + 0.58, duration: t, ease: 'sine.in' }, 0);
      s.tl.from(leaf.rotation, { z: a + (i % 2 ? -1.4 : 1.9), duration: t, ease: 'sine.out' }, 0);
      for (const e of [-1, 1]) {
        const half = pivot(s, leaf);
        const lobe = pivot(s, half);
        lobe.scale.x = e;
        fan.cut(i % 2 ? '#E89D24' : '#FBD455', [0.067, 0.016, 0],
          [[0, -0.073], [0.104, -0.033], [0.134, 0.013], [0.122, 0.051], [0.099, 0.048], [0.102, 0.077], [0.061, 0.095], [0.047, 0.087], [0.029, 0.105], [0.007, 0.092], [0, 0.04]], 0.006, lobe);
        for (const [vx, vy] of [[0.033, 0.09], [0.086, 0.071], [0.12, 0.016]]) {
          fan.rod('#FFEE91', [0, -0.063, 0.009], [vx, vy, 0.009], 0.005, 0.002, lobe);
        }
        if (e > 0) fan.rod('#DE9F41', [0, -0.065, 0], [0.024, -0.165, 0], 0.008, 0.003, lobe);
        s.tl.to(half.position, { x: 0.27 * e, y: 0.12, duration: 0.2, ease: 'power2.out' }, t);
        s.tl.to(half.position, { y: -0.21, duration: 0.38, ease: 'power1.in' }, t + 0.2);
        s.tl.to(half.rotation, { y: 1.97 * e, z: (1.7 + i * 0.37) * e, duration: 0.64, ease: 'sine.out' }, t);
      }
      s.tl.to(leaf.position, { y: y - 0.71, duration: 0.73, ease: 'power1.in' }, t);
      s.at(t, () => glint(s, s.p(x, y, -0.12), { color: '#FFDF8B', size: 0.17 }));
    }
    s.drop(canopy, 0.92, 0.19);
    const swing = glowMat(s, '#E8E2D0', { intensity: 1.4, opacity: 0 });
    const arcPt = (f: number, out: THREE.Vector3) => {
      const th = pv.rotation.z + f * Math.min(1.3, Math.max(0, 1.25 - pv.rotation.z));
      worldOf(G, -Math.sin(th) * 1.7, Math.cos(th) * 1.7, 0.02, out);
    };
    const arc = rope(s, { n: 22, width: 0.36, taper: 0.9, mat: swing.material, at: arcPt });
    s.tl.set(swing.opacity, { value: 0.55 }, 0.16);
    s.tl.to(pv.rotation, { z: -1.25, duration: 0.3, ease: 'power2.inOut' }, 0.14);
    s.drop(arc, 0.5, 0.2);
    s.at(0.16, () => s.fx.sfx('mythic_sword_draw', { volume: 0.28, rate: 0.7 }));
    s.at(0.32, () => {
      for (let i = 0; i < 6; i++) {
        const at = s.p(-1.2 + i * 0.48, 0.7 + Math.sin(i * 2.1) * 0.25, -0.05);
        s.fx.slash(at, { angle: 0.4 + s.rng() * 0.4, length: 0.22, width: 0.01, color: '#FFFFFF', duration: 0.14, intensity: 3.5, delay: i * 0.015 });
      }
      s.fx.light(s.p(0, 0.8, 0.2), { color: '#E8E2D0', intensity: 6, duration: 0.4 });
    });
    // silence: soft rings that never become a sound
    s.at(0.48, () => {
      for (let i = 0; i < 3; i++) s.fx.shockwave(s.p(0, 0, -0.1), { facing: 'camera', color: '#C9D8E6', radius: 1.2 + i * 0.3, duration: 0.55, thickness: 0.03, intensity: 0.9, delay: i * 0.1, ease: 'power1.out' });
    });
    word(s, '……', { t: 0.5, at: s.p(0, 1.12, 0.05), font: 'cjk', weight: 900, fill: '#E8E2D0', stroke: '#3A5F7D', w: 0.6, hold: 0.4 });
    s.drop(G, 0.62, 0.15);
  },

};

export default SET;
