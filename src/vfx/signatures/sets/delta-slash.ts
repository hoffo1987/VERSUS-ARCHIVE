import * as THREE from 'three/webgpu';
import type { Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  orbit,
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
    const S = stage(s, 0.92, -0.52, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.3);
    const ls = lightsaber(s, pv, '#6FC3FF', 0.95, 3, 0.6, '#E8C25A');
    popIn(s, S, 0, 0.1);
    s.tl.to(ls.blade.scale, { y: 1, duration: 0.1, ease: 'power2.out' }, 0.04);
    s.tl.to(ls.blade.scale, { y: 0.001, duration: 0.09, ease: 'power2.in' }, 0.8);
    s.at(0.04, () => {
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.25 });
      s.fx.light(worldOf(pv, 0, 0.4, 0.1), { color: '#6FC3FF', intensity: 8, duration: 0.75 });
    });
    for (const t of [0.12, 0.3, 0.5]) {
      s.at(t, () => {
        s.fx.bolt(worldOf(pv, 0, 0.05, 0.02), worldOf(pv, 0, 0.95, 0.02), { color: '#BFE8FF', segments: 8, jitter: 0.12, duration: 0.16, width: 0.012, intensity: 2.6 });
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
      { t: 0.3, w: 1.15, aspect: 0.3, px: 512, at: s.p(-0.4, 1.12, 0.06), blend: 'alpha', hold: 0.45 },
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
    word(s, "Himmel l'avrebbe fatto.", { t: 0.34, font: 'serif', italic: true, weight: 700, fill: '#EEF1F6', halo: '#7FA8E0', w: 1.7, aspect: 0.16, hold: 0.45 });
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
    const S = stage(s, -0.95, -0.5, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.55);
    sword(s, pv, { len: 1.0, w: 0.06, curve: 0.035, tip: 0.1, steel: '#C9CED6', emissive: '#C8102E', glowI: 0.3, guard: 'disc', guardW: 0.12, guardColor: '#141016', grip: '#2A0A10', gripLen: 0.24 });
    popIn(s, S, 0, 0.1);
    s.tl.to(pv.rotation, { z: -1.2, duration: 0.11, ease: 'power3.in' }, 0.12);
    const cutAt = s.p(0.72, 0.18, 0.26);
    s.at(0.2, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.35 });
      s.fx.slash(cutAt, { angle: -0.7, length: 1.3, width: 0.03, color: '#FF3B4A', duration: 0.3, intensity: 3.6 });
      sparks(s, cutAt, { color: ['#FFFFFF', '#C8102E'], count: 14 });
      s.fx.light(cutAt, { color: '#C8102E', intensity: 8, duration: 0.35 });
    });
    // the curse: black thorned marks spreading from the cut
    emblem(
      s,
      (c, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        c.lineCap = 'round';
        for (let i = 0; i < 9; i++) {
          let a = (i / 9) * TAU + s.rng() * 0.4;
          let x = cx;
          let y = cy;
          const len = w * (0.22 + s.rng() * 0.2);
          for (let j = 0; j < 7; j++) {
            const nx = x + Math.cos(a) * (len / 7);
            const ny = y + Math.sin(a) * (len / 7);
            c.strokeStyle = '#C8102E';
            c.lineWidth = w * 0.03 * (1 - j / 8);
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(nx, ny);
            c.stroke();
            c.strokeStyle = '#0B0709';
            c.lineWidth = w * 0.018 * (1 - j / 8);
            c.stroke();
            if (j % 2) poly(c, [[nx, ny], [nx + Math.cos(a + 1.2) * w * 0.03, ny + Math.sin(a + 1.2) * w * 0.03], [nx + Math.cos(a) * w * 0.01, ny + Math.sin(a) * w * 0.01]], { fill: '#0B0709' });
            x = nx;
            y = ny;
            a += (s.rng() - 0.5) * 0.9;
          }
        }
      },
      { t: 0.24, w: 0.9, at: s.p(0.78, 0.15, 0.2), blend: 'alpha', hold: 0.34, pop: 0.3, ease: 'power2.out', drift: 1.15 },
    );
    // …and seconds, please
    emblem(
      s,
      (c, w, h) => {
        c.fillStyle = '#F2EDE4';
        for (const [x, y] of [[0.16, 0.74], [0.24, 0.86]] as const) {
          c.beginPath();
          c.arc(w * x, h * y, w * 0.06, 0, TAU);
          c.fill();
        }
        c.fillRect(w * 0.18, h * 0.68, w * 0.16, h * 0.14);
        c.save();
        c.translate(w * 0.58, h * 0.42);
        c.rotate(-0.6);
        c.fillStyle = '#8A3B1A';
        c.beginPath();
        c.ellipse(0, 0, w * 0.32, h * 0.23, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#B5622E';
        c.beginPath();
        c.ellipse(-w * 0.04, -h * 0.05, w * 0.22, h * 0.13, 0, 0, TAU);
        c.fill();
        c.restore();
        c.strokeStyle = '#F2EDE4';
        c.lineWidth = w * 0.06;
        c.beginPath();
        c.moveTo(w * 0.22, h * 0.78);
        c.lineTo(w * 0.38, h * 0.62);
        c.stroke();
      },
      { t: 0.56, w: 0.42, at: s.p(-0.88, 1.0, 0.1), blend: 'alpha', hold: 0.34 },
    );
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
    const N = Math.round(28 * s.k);
    const petals: THREE.Group[] = [];
    for (let i = 0; i < N; i++) {
      const g = s.fx.add(new THREE.Group());
      g.position.copy(s.p(-0.92, 0, 0.12));
      s.billboard(g);
      const p = plane(s, g, petal, { w: 0.11, aspect: 1.8, color: '#F29BBF' });
      p.mesh.rotation.z = s.rng() * TAU;
      s.tl.to(p.mesh.rotation, { z: `+=${8 + s.rng() * 6}`, duration: 0.8, ease: 'none' }, 0.2);
      petals.push(g);
    }
    orbit(s, petals, { t: 0.2, dur: 0.38, radius: [0.4, 1.15], speed: 9, squash: 0.95, axisA: s.right, axisB: s.up, center: s.p(0, 0, -0.1) });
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
    const sign = emblem(
      s,
      (c, w, h) => {
        // the kitsune hand sign: ears (index + pinky), snout (middle + ring on the thumb)
        const ink = '#1E2228';
        poly(c, [[w * 0.28, h * 0.08], [w * 0.38, h * 0.42], [w * 0.24, h * 0.42]], { fill: ink });
        poly(c, [[w * 0.72, h * 0.08], [w * 0.76, h * 0.42], [w * 0.62, h * 0.42]], { fill: ink });
        c.fillStyle = ink;
        c.beginPath();
        c.ellipse(w * 0.5, h * 0.55, w * 0.3, h * 0.2, 0, 0, TAU);
        c.fill();
        poly(c, [[w * 0.34, h * 0.6], [w * 0.5, h * 0.95], [w * 0.66, h * 0.6]], { fill: ink });
        c.fillStyle = '#E07B2C';
        for (const e of [-1, 1]) {
          c.beginPath();
          c.ellipse(w * (0.5 + e * 0.12), h * 0.52, w * 0.04, h * 0.02, e * 0.4, 0, TAU);
          c.fill();
        }
        c.strokeStyle = '#E07B2C';
        c.lineWidth = 3;
        c.beginPath();
        c.ellipse(w * 0.5, h * 0.55, w * 0.3, h * 0.2, 0, 0, TAU);
        c.stroke();
      },
      { t: 0, w: 0.42, at: s.p(-0.95, 0.75, 0.1), blend: 'alpha', hold: 0.32 },
    );
    void sign;
    word(s, 'コン!', { t: 0.04, at: s.p(-0.95, 1.15, 0.08), font: 'cjk', weight: 900, fill: '#F2E6D6', stroke: '#E07B2C', w: 0.6, hold: 0.32 });
    s.at(0, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 0.75 }));
    // the jaws: two halves of a fox muzzle snap together on the right
    const J = stage(s, 1.0, 0.05, 0.1);
    const jaw = (top: boolean): Draw => (c, w, h) => {
      const y0 = top ? 0 : h;
      const y1 = top ? h * 0.78 : h * 0.22;
      c.fillStyle = '#E07B2C';
      c.beginPath();
      c.moveTo(w * 0.02, y0);
      c.quadraticCurveTo(w * 0.1, y1, w * 0.5, y1);
      c.quadraticCurveTo(w * 0.9, y1, w * 0.98, y0);
      c.closePath();
      c.fill();
      for (let i = 0; i < 7; i++) {
        const x = w * (0.14 + i * 0.12);
        const yy = top ? y1 - h * 0.02 : y1 + h * 0.02;
        const tl = i === 0 || i === 6 ? 0.34 : 0.2;
        poly(c, [[x - w * 0.05, yy], [x + w * 0.05, yy], [x, yy + (top ? 1 : -1) * h * tl]], { fill: '#FFF6E8' });
      }
      c.strokeStyle = '#6B2E0E';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(w * 0.02, y0);
      c.quadraticCurveTo(w * 0.1, y1, w * 0.5, y1);
      c.quadraticCurveTo(w * 0.9, y1, w * 0.98, y0);
      c.stroke();
    };
    const up = plane(s, J, jaw(true), { w: 0.8, aspect: 0.5, blend: 'alpha', at: [0, 0.75, 0] });
    const lo = plane(s, J, jaw(false), { w: 0.8, aspect: 0.5, blend: 'alpha', at: [0, -0.75, 0] });
    for (const m of [up.mat, lo.mat]) m.opacity = 0;
    for (const m of [up.mat, lo.mat]) s.tl.to(m, { opacity: 1, duration: 0.06 }, 0.2);
    s.tl.to(up.mesh.position, { y: 0.18, duration: 0.12, ease: 'power4.in' }, 0.24);
    s.tl.to(lo.mesh.position, { y: -0.18, duration: 0.12, ease: 'power4.in' }, 0.24);
    s.at(0.36, () => {
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 1.35 });
      s.fx.shake(0.14);
      sparks(s, s.p(1.0, 0.05, 0.2), { color: ['#FFE2B8', '#E07B2C'], count: 16, speed: [2, 4.5] });
      s.fx.light(s.p(1.0, 0.05, 0.3), { color: '#E07B2C', intensity: 9, duration: 0.35 });
    });
    s.tl.to(up.mesh.position, { y: 0.26, duration: 0.08, ease: 'power2.out' }, 0.38);
    s.tl.to(lo.mesh.position, { y: -0.26, duration: 0.08, ease: 'power2.out' }, 0.38);
    s.drop(J, 0.74, 0.2);
  },

  // Vicious — the black cormorant swoops onto the slab's corner and folds its wings; then one cold katana cut and black feathers.
  vicious: (s) => {
    const bird = (spread: boolean): Draw => (c, w, h) => {
      const ink = '#0E0F12';
      c.fillStyle = ink;
      c.beginPath();
      c.ellipse(w * 0.5, h * 0.58, w * 0.12, h * 0.2, -0.25, 0, TAU);
      c.fill();
      c.beginPath();
      c.ellipse(w * 0.6, h * 0.32, w * 0.06, h * 0.07, 0, 0, TAU);
      c.fill();
      poly(c, [[w * 0.64, h * 0.3], [w * 0.8, h * 0.34], [w * 0.64, h * 0.36]], { fill: '#C9A227' });
      poly(c, [[w * 0.42, h * 0.74], [w * 0.32, h * 0.98], [w * 0.5, h * 0.8]], { fill: ink });
      if (spread) {
        poly(c, [[w * 0.46, h * 0.5], [w * 0.02, h * 0.18], [w * 0.14, h * 0.36], [w * 0.04, h * 0.42], [w * 0.4, h * 0.62]], { fill: ink });
        poly(c, [[w * 0.56, h * 0.5], [w * 0.98, h * 0.12], [w * 0.88, h * 0.32], [w * 0.98, h * 0.38], [w * 0.6, h * 0.62]], { fill: ink });
      } else poly(c, [[w * 0.42, h * 0.46], [w * 0.36, h * 0.8], [w * 0.56, h * 0.62]], { fill: '#1E2026' });
      c.fillStyle = '#8E1A1F';
      c.beginPath();
      c.arc(w * 0.61, h * 0.3, w * 0.012, 0, TAU);
      c.fill();
    };
    const B = s.fx.add(new THREE.Group());
    s.billboard(B);
    const open = plane(s, B, bird(true), { w: 0.5, blend: 'alpha' });
    const shut = plane(s, B, bird(false), { w: 0.5, blend: 'alpha', opacity: 0 });
    const perch = s.p(-0.42, 0.98, 0.1);
    fly(s, B, { from: s.p(-1.9, 1.5, -0.1), to: perch, t: 0, dur: 0.24, arc: 0.12, ease: 'power2.out' });
    s.tl.to(open.mesh.scale, { y: 0.55, duration: 0.05, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0);
    s.tl.set(open.mat, { opacity: 0 }, 0.26);
    s.tl.set(shut.mat, { opacity: 1 }, 0.26);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.25 }));
    s.drop(B, 0.92, 0.2);
    // the cut
    const S = stage(s, 0.9, -0.45, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.9);
    sword(s, pv, { len: 1.0, w: 0.055, curve: 0.03, tip: 0.1, steel: '#C3C8CF', guard: 'disc', guardW: 0.11, guardColor: '#2B2B2B', grip: '#141414', gripLen: 0.24 });
    popIn(s, S, 0.28, 0.1);
    s.tl.to(pv.rotation, { z: -1.0, duration: 0.1, ease: 'power3.in' }, 0.38);
    s.at(0.46, () => {
      const at = s.p(0.25, 0.25, 0.28);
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
    const head = (out: THREE.Vector3) => {
      const a = Math.PI * 1.1 - st.u * TAU * 1.15;
      s.p(Math.cos(a) * 1.05, Math.sin(a) * 1.0 + 0.05 + st.u * 0.1, Math.sin(a) * 0.25, out);
    };
    s.tl.to(st, { u: 1, duration: 0.5, ease: 'power1.inOut' }, 0);
    const water = solidMat(s, '#2E6DB4', { metal: 0.3, rough: 0.15, emissive: '#1C4A8A', emissiveIntensity: 1.1 });
    const body = strip(s, { n: 28, width: 0.22, taper: 0.7, mat: water, head, side: s.toCam });
    s.drop(body, 0.6, 0.18);
    const crest = new THREE.Object3D();
    s.fx.onUpdate(() => head(crest.position));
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
};

export default SET;
